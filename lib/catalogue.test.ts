import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRanges, formatRanges, workingHoursFromTexts, textsFromWorkingHours, checkDoctor, checkService, fillDays } from './catalogue';

const DEPT = '00000000-0000-4000-8000-0000000000d1';

test('parses two ranges and sorts them', () => {
  const r = parseRanges('14:00-18:00, 09:00-13:00');
  assert.deepEqual(r, { ok: true, value: [['09:00', '13:00'], ['14:00', '18:00']] });
});

test('empty text means closed', () => {
  assert.deepEqual(parseRanges('   '), { ok: true, value: [] });
});

test('rejects bad format, reversed range and overlap', () => {
  assert.equal(parseRanges('9-13').ok, false);
  assert.equal(parseRanges('13:00-09:00').ok, false);
  assert.equal(parseRanges('09:00-13:00, 12:00-14:00').ok, false);
  assert.equal(parseRanges('25:00-26:00').ok, false);
});

test('round trip through seven day fields', () => {
  const texts = ['', '09:00-13:00, 14:00-18:00', '', '', '', '', '09:00-12:00'];
  const built = workingHoursFromTexts(texts);
  assert.ok(built.ok);
  assert.deepEqual(Object.keys(built.value).sort(), ['1', '6']);
  assert.deepEqual(textsFromWorkingHours(built.value), texts);
  assert.equal(formatRanges(built.value['1']), '09:00-13:00, 14:00-18:00');
});

test('doctor: slot length must be 5 to 60', () => {
  const base = { full_name: 'Dr. Test', department_id: DEPT, active: true, working_hours_text: ['', '09:00-12:00', '', '', '', '', ''] };
  assert.equal(checkDoctor({ ...base, slot_minutes: 4 }).ok, false);
  assert.equal(checkDoctor({ ...base, slot_minutes: 61 }).ok, false);
  const ok = checkDoctor({ ...base, slot_minutes: 15 });
  assert.ok(ok.ok);
  assert.deepEqual(ok.value.working_hours, { '1': [['09:00', '12:00']] });
});

test('doctor: department must be a uuid', () => {
  assert.equal(checkDoctor({ full_name: 'Dr. X', department_id: 'nope', slot_minutes: 15, working_hours_text: [] }).ok, false);
});

test('service: price becomes cents, negative price refused', () => {
  const base = { name: 'Cleaning', department_id: DEPT, duration_minutes: 30, currency: 'dzd', active: true };
  const ok = checkService({ ...base, price: 2500.5 });
  assert.ok(ok.ok);
  assert.equal(ok.value.price_cents, 250050);
  assert.equal('currency' in ok.value, false); // the unit comes from the clinic
  assert.equal(checkService({ ...base, price: -1 }).ok, false);
});

test('service: duration limited to 5 to 480 minutes', () => {
  assert.equal(checkService({ name: 'Long', department_id: DEPT, duration_minutes: 481, price: 0 }).ok, false);
});

test('fillDays copies one value into the chosen days only', () => {
  const base = ['', '09:00-12:00', '', '', '', '', ''];
  assert.deepEqual(fillDays(base, '08:00-12:00', [1, 2, 3, 4, 5]), ['', '08:00-12:00', '08:00-12:00', '08:00-12:00', '08:00-12:00', '08:00-12:00', '']);
  assert.deepEqual(fillDays(base, '10:00-11:00', [0, 1, 2, 3, 4, 5, 6]).every((x) => x === '10:00-11:00'), true);
});
