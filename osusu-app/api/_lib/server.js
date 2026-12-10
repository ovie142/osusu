// Shared server code for the Vercel functions. Runs only on Vercel, never in the browser.
import { createClient } from '@supabase/supabase-js';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { buildEmail } from './emails.js';

export const APP_URL = (process.env.APP_URL || 'https://www.osusumadam.com').replace(/\/$/, '');
const FROM = process.env.EMAIL_FROM || 'Osusu <no-reply@osusumadam.com>';
const REPLY_TO = process.env.EMAIL_REPLY_TO || 'admin@osusumadam.com';

export function missingEnv() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  return [
    !url && 'SUPABASE_URL',
    !process.env.SUPABASE_SECRET_KEY && 'SUPABASE_SECRET_KEY',
    !process.env.RESEND_API_KEY && 'RESEND_API_KEY',
    !process.env.CRON_SECRET && 'CRON_SECRET',
  ].filter(Boolean);
}

let client;
export function db() {
  if (!client) {
    client = createClient(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

export async function rpc(name, args) {
  const { data, error } = await db().rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
}

// ---------- who is calling ----------

function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : '';
}

function sameText(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function isCron(req) {
  return Boolean(process.env.CRON_SECRET) && sameText(bearer(req), process.env.CRON_SECRET);
}

// The signed-in Osusu user, from the token the app sends. Null if not signed in.
export async function currentUser(req) {
  const token = bearer(req);
  if (!token) return null;
  const { data, error } = await db().auth.getUser(token);
  return error ? null : data.user;
}

// ---------- unsubscribe links ----------

export function unsubToken(userId) {
  return createHmac('sha256', process.env.CRON_SECRET || '').update('unsub:' + userId).digest('hex').slice(0, 32);
}
export function checkUnsubToken(userId, token) {
  return Boolean(userId && token) && sameText(unsubToken(userId), token);
}
export function unsubscribeUrl(userId) {
  return `${APP_URL}/api/unsubscribe?u=${encodeURIComponent(userId)}&t=${unsubToken(userId)}`;
}

// ---------- sending ----------

function toMessage(e) {
  const unsub = unsubscribeUrl(e.to.user_id);
  const { subject, html, text } = buildEmail(e, { appUrl: APP_URL, unsubscribeUrl: unsub });
  return {
    from: FROM, to: [e.to.email], reply_to: REPLY_TO, subject, html, text,
    headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

async function resendBatch(messages) {
  const res = await fetch('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(messages),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

// Claims each email in the log (skips ones already sent), sends in batches of up to 100,
// and gives the claims back if Resend refuses a batch.
export async function sendAll(planned, { dryRun = false } = {}) {
  const result = { planned: planned.length, sent: 0, skipped: 0, failed: 0, errors: [] };
  const claimed = [];
  for (const e of planned) {
    if (dryRun) { claimed.push(e); continue; }
    const ok = await rpc('server_claim_email', {
      p_kind: e.kind, p_circle: e.circle?.id ?? null, p_round: e.round ?? null,
      p_user: e.subject.user_id, p_email: e.to.email,
    });
    if (ok) claimed.push(e); else result.skipped++;
  }
  if (dryRun) return { ...result, preview: claimed.map((e) => ({ kind: e.kind, to: e.to.email, circle: e.circle?.name, round: e.round })) };
  for (let i = 0; i < claimed.length; i += 100) {
    const chunk = claimed.slice(i, i + 100);
    try {
      await resendBatch(chunk.map(toMessage));
      result.sent += chunk.length;
    } catch (err) {
      result.failed += chunk.length;
      result.errors.push(String(err.message || err));
      for (const e of chunk) {
        await rpc('server_release_email', {
          p_kind: e.kind, p_circle: e.circle?.id ?? null, p_round: e.round ?? null, p_user: e.subject.user_id,
        }).catch(() => {});
      }
    }
  }
  return result;
}

// Sends one email straight away without logging (used for the admin test).
export async function sendOne(e) {
  await resendBatch([toMessage(e)]);
}
