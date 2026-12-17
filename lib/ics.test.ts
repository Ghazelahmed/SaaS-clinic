import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, buildIcsCalendar } from './ics';

test('ics uses UTC stamps and escapes text', () => {
  const ics = buildIcs({
    uid: 'abc',
    startsAt: '2026-12-14T08:00:00.000Z',
    endsAt: '2026-12-14T08:30:00.000Z',
    summary: 'Cleaning, with Dr. Benali; room 1',
    location: 'Atlas Polyclinic',
  });
  assert.match(ics, /DTSTART:20261214T080000Z/);
  assert.match(ics, /DTEND:20261214T083000Z/);
  assert.match(ics, /SUMMARY:Cleaning\\, with Dr\. Benali\\; room 1/);
  assert.match(ics, /BEGIN:VALARM/);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});

test('ics has no alarm when no reminder is chosen', () => {
  const ics = buildIcs({ uid: 'a', startsAt: '2026-12-14T08:00:00.000Z', endsAt: '2026-12-14T08:30:00.000Z', summary: 'Visit', alarms: [] });
  assert.doesNotMatch(ics, /BEGIN:VALARM/);
});

test('ics writes one alarm per chosen reminder, whole days as days', () => {
  const ics = buildIcs({ uid: 'a', startsAt: '2026-12-14T08:00:00.000Z', endsAt: '2026-12-14T08:30:00.000Z', summary: 'Visit', alarms: [1440, 120] });
  assert.match(ics, /TRIGGER:-P1D/);
  assert.match(ics, /TRIGGER:-PT120M/);
  assert.equal((ics.match(/BEGIN:VALARM/g) ?? []).length, 2);
});

test('calendar feed holds several events under one calendar name', () => {
  const ics = buildIcsCalendar([
    { uid: 'a', startsAt: '2026-12-14T08:00:00.000Z', endsAt: '2026-12-14T08:30:00.000Z', summary: 'One', alarms: [60] },
    { uid: 'b', startsAt: '2026-12-16T08:00:00.000Z', endsAt: '2026-12-16T08:30:00.000Z', summary: 'Two', alarms: [] },
  ], 'Atlas Polyclinic');
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 2);
  assert.match(ics, /X-WR-CALNAME:Atlas Polyclinic/);
});
