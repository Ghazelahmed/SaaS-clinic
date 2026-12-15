import { test } from 'node:test';
import assert from 'node:assert/strict';
import { owedCents } from './payment-rules';

test('owed is price minus discount minus paid', () => {
  assert.equal(owedCents(5000, 0, 0), 5000);
  assert.equal(owedCents(5000, 1000, 0), 4000);
  assert.equal(owedCents(5000, 1000, 2000), 2000);
});

test('owed never goes below zero', () => {
  assert.equal(owedCents(5000, 0, 9000), 0);
  assert.equal(owedCents(5000, 6000, 0), 0);
});
