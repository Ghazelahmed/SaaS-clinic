import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBeyondChangeCutoff, isWithinReplyWindow, localDay, reminderDue } from './wa-window';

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

test('reminder waits until 08:00 local on the visit day', () => {
  const evening = new Date('2026-12-14T19:00:00Z'); // 20:00 local, 12h after 08:00
  assert.equal(reminderDue(evening, at('2026-12-14T05:00:00Z'), TZ), false); // 06:00 local, 14h away
  assert.equal(reminderDue(evening, at('2026-12-14T07:00:00Z'), TZ), true); // 08:00 local
});

test('reminder goes out early when the visit is within 8 hours', () => {
  const morning = new Date('2026-12-14T09:00:00Z'); // 10:00 local visit
  assert.equal(reminderDue(morning, at('2026-12-14T00:30:00Z'), TZ), false); // 8.5h away, before 08:00
  assert.equal(reminderDue(morning, at('2026-12-14T02:00:00Z'), TZ), true); // 7h away, so send now
});

test('no reminder on another day or inside the 3-hour cutoff', () => {
  assert.equal(reminderDue(START, at('2026-12-13T20:00:00Z'), TZ), false);
  assert.equal(reminderDue(START, at('2026-12-14T12:00:00Z'), TZ), false);
});

test('a visit can be moved on any day while it is at least 3 hours away', () => {
  assert.equal(isBeyondChangeCutoff(new Date('2026-12-20T09:00:00Z'), new Date('2026-12-14T08:00:00Z')), true);
  assert.equal(isBeyondChangeCutoff(new Date('2026-12-14T12:00:00Z'), new Date('2026-12-14T09:30:00Z')), false);
});
