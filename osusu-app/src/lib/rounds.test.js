import assert from 'node:assert/strict';
import { dueDate, currentRound, memberStatus, money, formatDate, initials } from './rounds.js';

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

assert.equal(money(2000), '$2,000');
assert.equal(money('150.5'), '$150.50');
assert.equal(formatDate('2027-12-15'), 'Dec 15');
assert.equal(initials('grace adeyemi'), 'GA');
assert.equal(initials(''), '?');
console.log('rounds: all tests passed');
