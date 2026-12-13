import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs } from './ics';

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
