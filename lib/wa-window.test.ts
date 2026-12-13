import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWithinReplyWindow, localDay } from './wa-window';

const TZ = 'Africa/Algiers'; // UTC+1 all year
// Visit at 15:00 local on 2026-12-14 = 14:00Z
const START = new Date('2026-12-14T14:00:00Z');
const at = (iso: string) => new Date(iso);

test('allowed on the visit day, more than 3 hours before', () => {
  assert.equal(isWithinReplyWindow(START, at('2026-12-14T08:00:00Z'), TZ), true); // 09:00 local
});

test('allowed exactly 3 hours before (boundary is inclusive)', () => {
  assert.equal(isWithinReplyWindow(START, at('2026-12-14T11:00:00Z'), TZ), true); // 12:00 local
});

test('refused less than 3 hours before the visit', () => {
  assert.equal(isWithinReplyWindow(START, at('2026-12-14T11:30:00Z'), TZ), false); // 12:30 local
});

test('refused after the visit has started', () => {
  assert.equal(isWithinReplyWindow(START, at('2026-12-14T15:00:00Z'), TZ), false);
});

test('refused on the day before, even early in the morning', () => {
  assert.equal(isWithinReplyWindow(START, at('2026-12-13T20:00:00Z'), TZ), false);
});

test('refused on the day after', () => {
  assert.equal(isWithinReplyWindow(START, at('2026-12-15T06:00:00Z'), TZ), false);
});

test('day is judged in the clinic time zone, not UTC', () => {
  // 23:30 UTC on the 13th is already 00:30 on the 14th in Algiers
  assert.equal(localDay(at('2026-12-13T23:30:00Z'), TZ), '2026-12-14');
});
