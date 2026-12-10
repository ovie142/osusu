// Decides which emails to send. Pure functions: no network, easy to test.
import { dueDate, paymentFor } from '../../src/lib/rounds.js';

// Days before (+) or after (-) the due date that get a reminder.
export const REMINDER_DAYS = { 2: 'due_soon', 0: 'due_today', '-1': 'late_1', '-3': 'late_3' };

export function daysBetween(fromISO, toISO) {
  return Math.round((Date.parse(toISO + 'T00:00:00Z') - Date.parse(fromISO + 'T00:00:00Z')) / 86400000);
}

export function todayIn(timeZone = 'America/Chicago', now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function canEmail(m) {
  return m && m.email && m.email_reminders !== false && !m.blocked;
}

function byCircle(rows) {
  const out = {};
  for (const r of rows || []) (out[r.circle_id] ||= []).push(r);
  return out;
}

// Daily reminders. Returns a list of { kind, circle, round, due, subject (member row), to (member row), receiver, late }.
export function planReminders(data, today) {
  const members = byCircle(data.members);
  const payments = byCircle(data.payments);
  const payouts = byCircle(data.payouts);
  const out = [];
  for (const c of data.circles || []) {
    if (!c.started) continue;
    const ms = members[c.id] || [];
    const ps = payments[c.id] || [];
    for (let r = 1; r <= c.size; r++) {
      const due = dueDate(c.start_date, c.frequency, r);
      const kind = REMINDER_DAYS[daysBetween(today, due)];
      if (!kind) continue;
      if ((payouts[c.id] || []).some((o) => o.round === r)) continue; // pot already received
      const receiver = ms.find((m) => m.position === r) || null;
      const unpaid = ms.filter((m) => m.position !== r && !paymentFor(m, r, ps));
      for (const m of unpaid) {
        if (canEmail(m)) out.push({ kind, circle: c, round: r, due, subject: m, to: m, receiver });
      }
      // The organizer gets one summary on the first late day.
      if (kind === 'late_1' && unpaid.length) {
        const org = ms.find((m) => m.user_id === c.organizer_id);
        if (canEmail(org)) out.push({ kind: 'org_late', circle: c, round: r, due, subject: org, to: org, receiver, late: unpaid });
      }
    }
  }
  return out;
}

// Alerts when a payment is reported: the organizer and the receiver (not the payer, no duplicates).
export function planReported(data, paymentId, callerId) {
  const p = (data.payments || []).find((x) => x.id === paymentId);
  if (!p || p.payer_id !== callerId) return [];
  const c = (data.circles || []).find((x) => x.id === p.circle_id);
  if (!c) return [];
  const ms = (data.members || []).filter((m) => m.circle_id === c.id);
  const payer = ms.find((m) => m.user_id === p.payer_id) || { name: 'A member', user_id: p.payer_id };
  const receiver = ms.find((m) => m.position === p.round) || null;
  const org = ms.find((m) => m.user_id === c.organizer_id) || null;
  const due = dueDate(c.start_date, c.frequency, p.round);
  const out = [];
  if (org && org.user_id !== payer.user_id && canEmail(org)) {
    out.push({ kind: 'reported_org', circle: c, round: p.round, due, subject: payer, to: org, receiver, payment: p });
  }
  if (receiver && receiver.user_id !== payer.user_id && receiver.user_id !== org?.user_id && canEmail(receiver)) {
    out.push({ kind: 'reported_recv', circle: c, round: p.round, due, subject: payer, to: receiver, receiver, payment: p });
  }
  return out;
}

// When every payment of a round is confirmed, tell the receiver their pot is complete.
export function planPotReady(data, circleId, round, callerId) {
  const c = (data.circles || []).find((x) => x.id === circleId);
  if (!c || !(round >= 1 && round <= c.size)) return [];
  const ms = (data.members || []).filter((m) => m.circle_id === c.id);
  if (!ms.some((m) => m.user_id === callerId)) return [];
  const ps = (data.payments || []).filter((x) => x.circle_id === c.id);
  const receiver = ms.find((m) => m.position === round);
  if (!receiver || !canEmail(receiver)) return [];
  const others = ms.filter((m) => m.position !== round);
  const allConfirmed = others.length > 0 && others.every((m) => paymentFor(m, round, ps)?.status === 'confirmed');
  if (!allConfirmed) return [];
  if ((data.payouts || []).some((o) => o.circle_id === c.id && o.round === round)) return [];
  const due = dueDate(c.start_date, c.frequency, round);
  return [{ kind: 'pot_ready', circle: c, round, due, subject: receiver, to: receiver, receiver }];
}
