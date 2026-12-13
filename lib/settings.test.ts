import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSettings, applySettingsPatch, DEFAULT_SETTINGS } from './settings';

test('empty or missing settings return the defaults', () => {
  assert.deepEqual(sanitizeSettings({}), DEFAULT_SETTINGS);
  assert.deepEqual(sanitizeSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(sanitizeSettings('garbage'), DEFAULT_SETTINGS);
});

test('wrong types fall back to defaults instead of breaking the screen', () => {
  const s = sanitizeSettings({ tv: { showDoctor: 'yes', upNextRows: 'lots' }, booking: { minLeadMinutes: null } });
  assert.equal(s.tv.showDoctor, DEFAULT_SETTINGS.tv.showDoctor);
  assert.equal(s.tv.upNextRows, DEFAULT_SETTINGS.tv.upNextRows);
  assert.equal(s.booking.minLeadMinutes, DEFAULT_SETTINGS.booking.minLeadMinutes);
});

test('numbers are clamped to safe ranges', () => {
  const s = sanitizeSettings({ tv: { upNextRows: 99, servingCards: -3 }, booking: { maxDaysAhead: 0, minLeadMinutes: 5000 } });
  assert.equal(s.tv.upNextRows, 10);
  assert.equal(s.tv.servingCards, 0);
  assert.equal(s.booking.maxDaysAhead, 1);
  assert.equal(s.booking.minLeadMinutes, 1440);
});

test('footer text is trimmed and capped at 200 characters', () => {
  const s = sanitizeSettings({ tv: { footerText: `  ${'x'.repeat(500)}  ` } });
  assert.equal(s.tv.footerText.length, 200);
});

test('a partial patch changes only the keys it names', () => {
  const current = sanitizeSettings({ tv: { showRoom: false } });
  const next = applySettingsPatch(current, { tv: { showDoctor: false } });
  assert.equal(next.tv.showDoctor, false);
  assert.equal(next.tv.showRoom, false); // kept from the current value
  assert.equal(next.booking.showPrices, true);
});

test('a patch cannot inject unknown sections', () => {
  const next = applySettingsPatch({}, { admin: { root: true }, tv: { showDoctor: false } });
  assert.equal((next as unknown as Record<string, unknown>).admin, undefined);
});
