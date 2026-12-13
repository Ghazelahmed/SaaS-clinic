import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSlots, type WorkingHours } from './slots';
import { zonedToUtc, weekdayOf } from './time';

const TZ = 'Europe/Paris';
// Monday 2026-12-14. Sunday is 2026-12-13.
const MONDAY = '2026-12-14';
const SUNDAY = '2026-12-13';
const EARLY = new Date('2026-12-11T00:00:00Z'); // before any test slot

const hours: WorkingHours = {
  '1': [['09:00', '13:00'], ['14:00', '18:00']],
  '2': [['09:00', '13:00']],
};

test('zonedToUtc converts Paris winter time (UTC+1)', () => {
  assert.equal(zonedToUtc(MONDAY, '09:00', TZ).toISOString(), '2026-12-14T08:00:00.000Z');
});

test('zonedToUtc converts Paris summer time (UTC+2)', () => {
  assert.equal(zonedToUtc('2026-07-06', '09:00', TZ).toISOString(), '2026-07-06T07:00:00.000Z');
});

test('weekdayOf is timezone independent', () => {
  assert.equal(weekdayOf(MONDAY), 1);
  assert.equal(weekdayOf(SUNDAY), 0);
});

test('closed day returns no slots', () => {
  const slots = computeSlots({
    date: SUNDAY, timezone: TZ, workingHours: hours, slotMinutes: 15,
    durationMinutes: 30, booked: [], now: EARLY,
  });
  assert.deepEqual(slots, []);
});

test('generates slots on a 15-minute grid inside each working window, skipping the lunch gap', () => {
  const slots = computeSlots({
    date: MONDAY, timezone: TZ, workingHours: hours, slotMinutes: 60,
    durationMinutes: 60, booked: [], now: EARLY,
  });
  const labels = slots.map((s) => s.label);
  assert.deepEqual(labels, ['09:00', '10:00', '11:00', '12:00', '14:00', '15:00', '16:00', '17:00']);
});

test('a service must fully fit inside the working window', () => {
  // 60-minute service in a 09:00-13:00 window with 15-minute grid: last start is 12:00.
  const slots = computeSlots({
    date: MONDAY, timezone: TZ, workingHours: { '1': [['09:00', '13:00']] }, slotMinutes: 15,
    durationMinutes: 60, booked: [], now: EARLY,
  });
  assert.equal(slots.at(-1)?.label, '12:00');
});

test('existing bookings block overlapping starts and leave adjacent ones free', () => {
  // Booked 10:00-11:00 Paris time (09:00-10:00 UTC in winter).
  const booked = [{
    startsAt: zonedToUtc(MONDAY, '10:00', TZ),
    endsAt: zonedToUtc(MONDAY, '11:00', TZ),
  }];
  const slots = computeSlots({
    date: MONDAY, timezone: TZ, workingHours: { '1': [['09:00', '13:00']] }, slotMinutes: 15,
    durationMinutes: 30, booked, now: EARLY,
  });
  const labels = slots.map((s) => s.label);
  // 09:30-10:00 touches the booking start but does not overlap it: allowed.
  assert.ok(labels.includes('09:30'));
  // 09:45-10:15 overlaps: blocked. 10:00 and 10:30 are blocked too.
  assert.ok(!labels.includes('09:45'));
  assert.ok(!labels.includes('10:00'));
  assert.ok(!labels.includes('10:30'));
  // 11:00 starts exactly when the booking ends: allowed.
  assert.ok(labels.includes('11:00'));
});

test('slots in the past or inside the lead time are removed', () => {
  const now = zonedToUtc(MONDAY, '10:20', TZ);
  const slots = computeSlots({
    date: MONDAY, timezone: TZ, workingHours: { '1': [['09:00', '12:00']] }, slotMinutes: 15,
    durationMinutes: 30, booked: [], now, minLeadMinutes: 30,
  });
  // Earliest allowed start is 10:50 with a 30-minute lead, so 10:45 is out and 11:00 is first.
  assert.equal(slots[0].label, '11:00');
  assert.ok(slots.every((s) => new Date(s.startsAt) >= new Date(now.getTime() + 30 * 60_000)));
});
