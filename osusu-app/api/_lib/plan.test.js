import assert from 'node:assert/strict';
import { planReminders, planReported, planPotReady, daysBetween, todayIn } from './plan.js';
import { buildEmail } from './emails.js';

const C = { id: 'c1', name: 'Family', amount: 50, frequency: 'weekly', size: 3, start_date: '2026-12-01', organizer_id: 'u1', started: true };
const M = (id, pos, extra = {}) => ({ circle_id: 'c1', user_id: id, position: pos, previous_user_ids: [], name: id.toUpperCase() + ' Name', pay_handle: 'Zelle: 555', email: id + '@x.com', email_reminders: true, blocked: false, ...extra });
const base = { circles: [C], members: [M('u1', 1), M('u2', 2), M('u3', 3)], payments: [], payouts: [] };

assert.equal(daysBetween('2026-12-01', '2026-12-03'), 2);
assert.match(todayIn('America/Chicago', new Date('2026-12-09T03:00:00Z')), /^2026-12-08$/);

// Round 2 is due Dec 8. Two days before: u1 and u3 owe (u2 receives).
let p = planReminders(base, '2026-12-06');
assert.deepEqual(p.map((e) => `${e.kind}:${e.to.user_id}:${e.round}`).sort(), ['due_soon:u1:2', 'due_soon:u3:2']);
// due today
assert.deepEqual(planReminders(base, '2026-12-08').map((e) => e.kind), ['due_today', 'due_today']);
// a reported payment stops the reminder
p = planReminders({ ...base, payments: [{ id: 'p1', circle_id: 'c1', round: 2, payer_id: 'u3', status: 'reported' }] }, '2026-12-08');
assert.deepEqual(p.map((e) => e.to.user_id), ['u1']);
// late day 1: members + organizer summary; Dec 1 round 1 is 8 days late (no more reminders)
p = planReminders(base, '2026-12-09');
assert.deepEqual(p.map((e) => `${e.kind}:${e.to.user_id}`).sort(), ['late_1:u1', 'late_1:u3', 'org_late:u1']);
assert.equal(p.find((e) => e.kind === 'org_late').late.length, 2);
// late day 3 then nothing on day 2/4
assert.equal(planReminders(base, '2026-12-11').filter((e) => e.kind === 'late_3').length, 2);
assert.equal(planReminders(base, '2026-12-10').length, 0);
// reminders off / blocked / not started / pot received
assert.equal(planReminders({ ...base, members: [M('u1', 1, { email_reminders: false }), M('u2', 2), M('u3', 3, { blocked: true })] }, '2026-12-08').length, 0);
assert.equal(planReminders({ ...base, circles: [{ ...C, started: false }] }, '2026-12-08').length, 0);
assert.equal(planReminders({ ...base, payouts: [{ circle_id: 'c1', round: 2 }] }, '2026-12-08').length, 0);
// replaced member: old payment still counts for the place
p = planReminders({ ...base, members: [M('u1', 1), M('u2', 2), M('u9', 3, { previous_user_ids: ['u3'] })],
  payments: [{ id: 'p1', circle_id: 'c1', round: 2, payer_id: 'u3', status: 'confirmed' }] }, '2026-12-08');
assert.deepEqual(p.map((e) => e.to.user_id), ['u1']);

// reported alert: u3 pays round 2 → organizer u1 and receiver u2
const withPay = { ...base, payments: [{ id: 'p1', circle_id: 'c1', round: 2, payer_id: 'u3', status: 'reported', method: 'Zelle' }] };
assert.deepEqual(planReported(withPay, 'p1', 'u3').map((e) => `${e.kind}:${e.to.user_id}`), ['reported_org:u1', 'reported_recv:u2']);
assert.equal(planReported(withPay, 'p1', 'u1').length, 0, 'only the payer can trigger');
// organizer is the receiver → one email
const r1 = { ...base, payments: [{ id: 'p2', circle_id: 'c1', round: 1, payer_id: 'u3', status: 'reported' }] };
assert.deepEqual(planReported(r1, 'p2', 'u3').map((e) => e.to.user_id), ['u1']);

// pot ready only when all others confirmed
const partial = { ...base, payments: [{ id: 'a', circle_id: 'c1', round: 2, payer_id: 'u1', status: 'confirmed' }, { id: 'b', circle_id: 'c1', round: 2, payer_id: 'u3', status: 'reported' }] };
assert.equal(planPotReady(partial, 'c1', 2, 'u1').length, 0);
const full = { ...partial, payments: partial.payments.map((x) => ({ ...x, status: 'confirmed' })) };
assert.deepEqual(planPotReady(full, 'c1', 2, 'u1').map((e) => `${e.kind}:${e.to.user_id}`), ['pot_ready:u2']);
assert.equal(planPotReady(full, 'c1', 2, 'stranger').length, 0, 'non-members cannot trigger');
assert.equal(planPotReady({ ...full, payouts: [{ circle_id: 'c1', round: 2 }] }, 'c1', 2, 'u1').length, 0);

// every email kind builds, escapes HTML and carries the unsubscribe link
const opts = { appUrl: 'https://www.osusumadam.com', unsubscribeUrl: 'https://www.osusumadam.com/api/unsubscribe?u=x&t=y' };
const all = [...planReminders(base, '2026-12-06'), ...planReminders(base, '2026-12-09'), ...planReported(withPay, 'p1', 'u3'), ...planPotReady(full, 'c1', 2, 'u1'),
  { kind: 'test', to: { name: 'Owner', user_id: 'a' }, subject: { user_id: 'a' } }];
for (const e of all) {
  const m = buildEmail(e, opts);
  assert.ok(m.subject && m.html.includes('Stop reminder emails') && m.text.includes(opts.unsubscribeUrl), e.kind);
}
const evil = buildEmail({ ...planReminders(base, '2026-12-06')[0], circle: { ...C, name: '<script>x</script>' } }, opts);
assert.ok(!evil.html.includes('<script>'), 'escapes names');
console.log(buildEmail(planReminders(base, '2026-12-06')[0], opts).text);
console.log('\nall plan/email tests passed');
// currency shows in emails
const naira = buildEmail({ ...planReminders(base, '2026-12-06')[0], circle: { ...C, amount: 50000, currency: 'NGN' } }, opts);
assert.ok(naira.subject.includes('₦50,000') && naira.text.includes('₦50,000') && !naira.text.includes('$'), naira.subject);
console.log('currency email ok');
