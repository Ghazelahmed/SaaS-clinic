import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickDoctor, worksOn } from './queue-assign';

test('the doctor with nobody waiting is picked first', () => {
  const pick = pickDoctor([
    { id: 'a', name: 'Sara', held: 3 },
    { id: 'b', name: 'Karim', held: 0 },
    { id: 'c', name: 'Amine', held: 1 },
  ]);
  assert.equal(pick?.id, 'b');
});

test('ties go to name order', () => {
  const pick = pickDoctor([
    { id: 'a', name: 'Sara', held: 1 },
    { id: 'b', name: 'Amine', held: 1 },
  ]);
  assert.equal(pick?.id, 'b');
});

test('nobody on duty gives null', () => {
  assert.equal(pickDoctor([]), null);
});

test('working hours tell whether a doctor works on a weekday', () => {
  const hours = { '1': [['09:00', '13:00']], '3': [] };
  assert.equal(worksOn(hours, 1), true);
  assert.equal(worksOn(hours, 3), false);
  assert.equal(worksOn(hours, 0), false);
  assert.equal(worksOn(null, 1), false);
});
