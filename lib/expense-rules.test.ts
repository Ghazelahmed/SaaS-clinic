import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkExpense, cashDifference } from './expense-rules';
import { addDays } from './time';

const good = { expense_date: '2026-12-10', category: 'rent', amount: 45000, note: '  December rent ' };

test('a valid expense is stored in cents with a trimmed note', () => {
  const r = checkExpense(good);
  assert.ok(r.ok);
  assert.equal(r.value.amount_cents, 4_500_000);
  assert.equal(r.value.note, 'December rent');
});

test('refuses a bad date, an unknown category and a zero amount', () => {
  assert.equal(checkExpense({ ...good, expense_date: '10/12/2026' }).ok, false);
  assert.equal(checkExpense({ ...good, category: 'bribes' }).ok, false);
  assert.equal(checkExpense({ ...good, amount: 0 }).ok, false);
});

test('cash difference: positive means extra cash, negative means short', () => {
  assert.equal(cashDifference(10000, 10000), 0);
  assert.equal(cashDifference(10000, 12500), 2500);
  assert.equal(cashDifference(10000, 9000), -1000);
});

test('addDays moves across month and year ends', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-02-27', 2), '2026-03-01');
});
