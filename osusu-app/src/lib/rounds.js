// Date and money helpers. Dates are plain 'YYYY-MM-DD' strings so time zones never shift a due date.

export const FREQ_LABEL = { weekly: 'weekly', biweekly: 'every 2 weeks', monthly: 'monthly' };

export function dueDate(startISO, frequency, round) {
  const [y, m, d] = startISO.split('-').map(Number);
  let dt;
  if (frequency === 'monthly') {
    const first = new Date(Date.UTC(y, m - 1 + (round - 1), 1));
    const daysInMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    dt = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, daysInMonth)));
  } else {
    const step = frequency === 'weekly' ? 7 : 14;
    dt = new Date(Date.UTC(y, m - 1, d + step * (round - 1)));
  }
  return dt.toISOString().slice(0, 10);
}

// The round whose due date is today or next. After the last due date the circle is finished.
export function currentRound(startISO, frequency, size, today = todayISO()) {
  for (let r = 1; r <= size; r++) {
    if (dueDate(startISO, frequency, r) >= today) return { round: r, finished: false };
  }
  return { round: size, finished: true };
}

export function todayISO(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatDate(iso, withYear = false) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}${withYear ? `, ${y}` : ''}`;
}

export function money(n) {
  const v = Number(n);
  return '$' + v.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

// Status of one member in one round.
// receiver: gets the pot this round (their own share is counted as paid)
// paid: confirmed by the receiver or organizer
// pending: member says they paid, waiting for confirmation
// owes: nothing reported yet
// A replaced member's earlier payments still count for the place (previous_user_ids).
export function memberIds(member) {
  return [member.user_id, ...(member.previous_user_ids || [])];
}

export function paymentFor(member, round, payments) {
  const ids = memberIds(member);
  return payments.find((x) => x.round === round && ids.includes(x.payer_id)) || null;
}

export function memberStatus(member, round, payments) {
  if (member.position === round) return 'receiver';
  const p = paymentFor(member, round, payments);
  if (!p) return 'owes';
  return p.status === 'confirmed' ? 'paid' : 'pending';
}

// "owes" after the due date has passed becomes "late".
export function withLate(status, due, today = todayISO()) {
  return status === 'owes' && due < today ? 'late' : status;
}

// A payment reported after its due date.
export function paidLate(payment, due) {
  return Boolean(payment) && todayISO(new Date(payment.reported_at)) > due;
}

// On-time record for one member: rounds they had to pay that are already due.
export function onTimeRecord(member, circle, payments, today = todayISO()) {
  let due = 0, onTime = 0;
  for (let r = 1; r <= circle.size; r++) {
    const d = dueDate(circle.start_date, circle.frequency, r);
    if (d >= today) break;
    if (member.position === r) continue;
    due++;
    const p = paymentFor(member, r, payments);
    if (p && !paidLate(p, d)) onTime++;
  }
  return { due, onTime };
}

export function initials(name) {
  const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
