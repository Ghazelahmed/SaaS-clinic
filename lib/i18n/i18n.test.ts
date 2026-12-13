import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveLocale, resolveFromList } from './resolve';
import { format, LOCALE_DIR, MESSAGES } from './messages';

test('explicit cookie choice wins over the browser language', () => {
  assert.equal(resolveLocale('fr', 'ar-DZ,ar;q=0.9,en;q=0.8'), 'fr');
});

test('invalid cookie is ignored and the browser list is used', () => {
  assert.equal(resolveLocale('de', 'fr-FR,fr;q=0.9'), 'fr');
});

test('Accept-Language is ranked by q value', () => {
  assert.equal(resolveLocale(null, 'en;q=0.4,ar;q=0.9'), 'ar');
});

test('regional tags map to their language', () => {
  assert.equal(resolveLocale(null, 'ar-DZ'), 'ar');
  assert.equal(resolveLocale(null, 'fr-CA'), 'fr');
});

test('unsupported languages fall back to English', () => {
  assert.equal(resolveLocale(null, 'de-DE,es;q=0.8'), 'en');
  assert.equal(resolveLocale(null, null), 'en');
});

test('navigator language list on the client resolves the same way', () => {
  assert.equal(resolveFromList(['ar-DZ', 'en-US']), 'ar');
});

test('Arabic is right-to-left, French and English are left-to-right', () => {
  assert.equal(LOCALE_DIR.ar, 'rtl');
  assert.equal(LOCALE_DIR.fr, 'ltr');
  assert.equal(LOCALE_DIR.en, 'ltr');
});

test('every language has the same message keys (also enforced by the type checker)', () => {
  const keys = Object.keys(MESSAGES.en).sort();
  assert.deepEqual(Object.keys(MESSAGES.fr).sort(), keys);
  assert.deepEqual(Object.keys(MESSAGES.ar).sort(), keys);
});

test('no message is empty', () => {
  for (const locale of ['en', 'fr', 'ar'] as const) {
    for (const [key, value] of Object.entries(MESSAGES[locale])) {
      assert.ok(value.trim().length > 0, `${locale}:${key} is empty`);
    }
  }
});

test('placeholders are substituted in every language', () => {
  assert.equal(format(MESSAGES.fr['tv.announce'], { code: 'G 007', room: '' }), 'Numéro G 007, veuillez vous rendre.');
  assert.equal(format(MESSAGES.en['booking.minutes'], { n: 20 }), '20 min');
  assert.equal(format(MESSAGES.ar['rec.delay'], { m: 15 }), 'إبلاغ بتأخير +15 د');
});

test('missing placeholder values stay visible', () => {
  assert.equal(format('Hi {name}', {}), 'Hi {name}');
});

test('TV announcements contain no patient name: only the queue number and room', () => {
  const text = format(MESSAGES.en['tv.announce'], { code: 'D 014', room: ' to Dental 1' });
  assert.equal(text, 'Number D 014, please proceed to Dental 1.');
});
