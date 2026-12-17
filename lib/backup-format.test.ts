import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP_TABLES, BACKUP_VERSION, checkInfo, fromCell, toCell } from './backup-format';

test('toCell keeps numbers and booleans and turns objects into JSON text', () => {
  assert.equal(toCell(12), 12);
  assert.equal(toCell(false), false);
  assert.equal(toCell(null), null);
  assert.equal(toCell(undefined), null);
  assert.equal(toCell({ a: 1 }), '{"a":1}');
  assert.equal(toCell(new Date('2026-01-02T03:04:05.000Z')), '2026-01-02T03:04:05.000Z');
  assert.equal(toCell('+213555000111'), '+213555000111');
});

test('fromCell turns empty cells into null and reads rich text and formula results', () => {
  assert.equal(fromCell('', 'notes'), null);
  assert.equal(fromCell(null, 'notes'), null);
  assert.equal(fromCell({ richText: [{ text: 'Ab' }, { text: 'c' }] }, 'name'), 'Abc');
  assert.equal(fromCell({ result: 7 }, 'amount_cents'), 7);
  assert.equal(fromCell(true, 'active'), true);
});

test('fromCell parses JSON only for the listed columns', () => {
  assert.deepEqual(fromCell('{"mon":[]}', 'working_hours', ['working_hours']), { mon: [] });
  assert.equal(fromCell('{not text', 'notes'), '{not text');
  assert.throws(() => fromCell('{bad', 'working_hours', ['working_hours']), /not valid JSON/);
});

test('checkInfo accepts this format and refuses other files or newer versions', () => {
  assert.equal(checkInfo({ format: 'clinic-backup', version: BACKUP_VERSION }), null);
  assert.match(checkInfo({ format: 'other' }) ?? '', /not a clinic backup/);
  assert.match(checkInfo(null) ?? '', /not a clinic backup/);
  assert.match(checkInfo({ format: 'clinic-backup', version: BACKUP_VERSION + 1 }) ?? '', /newer version/);
});

test('restore order puts parents before children and never includes login accounts', () => {
  const names = BACKUP_TABLES.map((t) => t.table);
  assert.ok(names.indexOf('departments') < names.indexOf('doctors'));
  assert.ok(names.indexOf('doctors') < names.indexOf('appointments'));
  assert.ok(names.indexOf('appointments') < names.indexOf('payments'));
  assert.ok(!names.includes('staff_members'));
  assert.ok(!names.includes('otp_requests'));
});
