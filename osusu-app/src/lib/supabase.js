import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const PENDING_JOIN = 'osusu.pendingJoin';
export const configured = Boolean(url && key);
export const supabase = configured ? createClient(url, key) : null;

// Turns a Supabase/Postgres error into a sentence for the screen.
export function errorText(error) {
  if (!error) return '';
  const msg = error.message || String(error);
  if (/Invalid login credentials/i.test(msg)) return 'Wrong email or password.';
  if (/Email not confirmed/i.test(msg)) return 'Check your email and tap the confirmation link first.';
  return msg;
}

// Loads everything one circle screen needs.
export async function loadCircle(id) {
  const [c, m, p, n, o] = await Promise.all([
    supabase.from('circles').select('*').eq('id', id).maybeSingle(),
    supabase.from('circle_members').select('*').eq('circle_id', id).order('position'),
    supabase.from('payments').select('*').eq('circle_id', id),
    supabase.from('round_notes').select('*').eq('circle_id', id),
    supabase.from('payouts').select('*').eq('circle_id', id),
  ]);
  const err = c.error || m.error || p.error || n.error || o.error;
  if (err) throw err;
  if (!c.data) return null;
  const ids = m.data.map((x) => x.user_id);
  const prof = ids.length
    ? await supabase.from('profiles').select('id, full_name, pay_handle').in('id', ids)
    : { data: [] };
  if (prof.error) throw prof.error;
  const byId = Object.fromEntries(prof.data.map((x) => [x.id, x]));
  const members = m.data.map((x) => ({
    ...x,
    name: byId[x.user_id]?.full_name || 'Member',
    pay_handle: byId[x.user_id]?.pay_handle || '',
  }));
  return { circle: c.data, members, payments: p.data, notes: n.data, payouts: o.data };
}

// Asks the server to email alerts (payment reported / pot complete). Never blocks the app:
// if email isn't set up or the request fails, nothing changes on screen.
export async function notify(body) {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch('/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      keepalive: true,
    });
  } catch { /* alerts are best-effort */ }
}
