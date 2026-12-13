import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone } from './phone';

test('spaces and dashes are removed', () => {
  assert.equal(normalizePhone('+213 555 12 34 56'), '+213555123456');
  assert.equal(normalizePhone('+213-555-12-34-56'), '+213555123456');
});

test('a local number with a leading 0 gets the default country code', () => {
  assert.equal(normalizePhone('0555 12 34 56'), '+213555123456');
});

test('a 00 prefix becomes +', () => {
  assert.equal(normalizePhone('00213 555 123 456'), '+213555123456');
});

test('digits without + get one', () => {
  assert.equal(normalizePhone('213555123456'), '+213555123456');
});

test('garbage and too-short numbers are rejected', () => {
  assert.equal(normalizePhone('abc'), null);
  assert.equal(normalizePhone('+123'), null);
  assert.equal(normalizePhone(''), null);
});
