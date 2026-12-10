import assert from 'node:assert/strict';
import { dueDate, currentRound, memberStatus, money, formatDate, initials, withLate, paidLate, onTimeRecord } from './rounds.js';

assert.equal(dueDate('2027-01-01', 'monthly', 1), '2027-01-01');
assert.equal(dueDate('2027-01-31', 'monthly', 2), '2027-02-28'); // short month clamps
assert.equal(dueDate('2027-01-31', 'monthly', 3), '2027-03-31');
assert.equal(dueDate('2026-11-15', 'monthly', 3), '2027-01-15'); // crosses the year
assert.equal(dueDate('2027-01-01', 'weekly', 3), '2027-01-15');
assert.equal(dueDate('2027-01-01', 'biweekly', 2), '2027-01-15');

assert.deepEqual(currentRound('2027-01-01', 'monthly', 10, '2026-12-07'), { round: 1, finished: false });
assert.deepEqual(currentRound('2027-01-01', 'monthly', 10, '2027-01-01'), { round: 1, finished: false });
assert.deepEqual(currentRound('2027-01-01', 'monthly', 10, '2027-01-02'), { round: 2, finished: false });
assert.deepEqual(currentRound('2027-01-01', 'monthly', 3, '2027-04-01'), { round: 3, finished: true });

const pays = [
  { round: 2, payer_id: 'a', status: 'confirmed' },
  { round: 2, payer_id: 'b', status: 'reported' },
];
assert.equal(memberStatus({ user_id: 'c', position: 2 }, 2, pays), 'receiver');
assert.equal(memberStatus({ user_id: 'a', position: 1 }, 2, pays), 'paid');
assert.equal(memberStatus({ user_id: 'b', position: 3 }, 2, pays), 'pending');
assert.equal(memberStatus({ user_id: 'd', position: 4 }, 2, pays), 'owes');

// replaced member: old payer's payment still counts
assert.equal(memberStatus({ user_id: 'new', previous_user_ids: ['a'], position: 5 }, 2, pays), 'paid');
assert.equal(withLate('owes', '2027-01-01', '2027-01-02'), 'late');
assert.equal(withLate('owes', '2027-01-02', '2027-01-02'), 'owes');
assert.equal(withLate('paid', '2027-01-01', '2027-02-01'), 'paid');
assert.equal(paidLate({ reported_at: '2027-01-05T12:00:00' }, '2027-01-01'), true);
assert.equal(paidLate({ reported_at: '2027-01-01T12:00:00' }, '2027-01-01'), false);
const circ = { size: 4, start_date: '2027-01-01', frequency: 'weekly' };
const rec = onTimeRecord({ user_id: 'z', position: 2 }, circ,
  [{ round: 1, payer_id: 'z', status: 'confirmed', reported_at: '2027-01-01T09:00:00' },
   { round: 3, payer_id: 'z', status: 'confirmed', reported_at: '2027-01-20T09:00:00' }], '2027-01-25');
assert.deepEqual(rec, { due: 3, onTime: 1 }); // r1 on time, r2 is theirs, r3 paid late, r4 (Jan 22) missed
assert.equal(money(2000), '$2,000');
assert.equal(money('150.5'), '$150.50');
assert.equal(formatDate('2027-12-15'), 'Dec 15');
assert.equal(initials('grace adeyemi'), 'GA');
assert.equal(initials(''), '?');
console.log('rounds: all tests passed');

// ---------- currencies (update 6) ----------
import { money as m2, moneyList, currencyInfo, CURRENCIES } from './rounds.js';
assert.equal(m2(50000, 'NGN'), '₦50,000');
assert.equal(m2(500, 'GHS'), 'GH₵500');
assert.equal(m2(150.5, 'GBP'), '£150.50');
assert.equal(m2(25000, 'XAF'), 'FCFA 25,000');
assert.equal(m2(50, 'CAD'), 'CA$50');
assert.equal(m2(50), '$50');
assert.equal(m2(50, 'ZZZ'), '$50', 'unknown code falls back to USD');
assert.equal(moneyList({ NGN: 450000, USD: 1200, GBP: 0 }), '$1,200 · ₦450,000');
assert.equal(moneyList({}), '$0');
assert.equal(currencyInfo('KES').name, 'Kenyan shilling');
assert.equal(new Set(CURRENCIES.map((c) => c.code)).size, CURRENCIES.length);
console.log('currency: all tests passed');
