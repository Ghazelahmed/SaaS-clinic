import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanParam, templatePayload } from './wa-payload';

test('cleanParam removes newlines, tabs and repeated spaces', () => {
  assert.equal(cleanParam('Hi\nAhmed\t\tthere    now'), 'Hi Ahmed there now');
});

test('cleanParam caps length at 1024', () => {
  assert.equal(cleanParam('x'.repeat(2000)).length, 1024);
});

test('template with body params and quick-reply buttons', () => {
  const p = templatePayload(
    { name: 'booking_confirmation', lang: 'fr', params: ['Yacine', 'Dentisterie'] },
    [{ id: 'CONFIRM:abc', title: 'Confirmer' }, { id: 'CANCEL:abc', title: 'Annuler' }],
  );
  assert.equal(p.name, 'booking_confirmation');
  assert.deepEqual(p.language, { code: 'fr' });
  assert.equal(p.components[0].type, 'body');
  assert.deepEqual(p.components[0].parameters, [{ type: 'text', text: 'Yacine' }, { type: 'text', text: 'Dentisterie' }]);
  assert.deepEqual(p.components[1], {
    type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: 'CONFIRM:abc' }],
  });
});

test('OTP template carries the copy-code button and no quick replies', () => {
  const p = templatePayload({ name: 'otp_code', lang: 'en', params: ['4821'], copyCode: '4821' });
  const copy = p.components.find((c) => c.sub_type === 'url');
  assert.deepEqual(copy, { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: '4821' }] });
  assert.equal(p.components.some((c) => c.sub_type === 'quick_reply'), false);
});

test('at most three buttons are sent', () => {
  const buttons = [1, 2, 3, 4].map((i) => ({ id: `B${i}`, title: `b${i}` }));
  const p = templatePayload({ name: 'x', lang: 'en', params: [] }, buttons);
  assert.equal(p.components.length, 3);
});
