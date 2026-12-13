/**
 * Phone normalising for patients and staff. Pure, so it can be unit tested and used in the browser too.
 * Accepts spaces, dashes, dots and brackets, "00" or "0" prefixes, and returns E.164 (+ and digits) or null.
 */
export const DEFAULT_COUNTRY_CODE = '+213';

export function normalizePhone(raw: string, countryCode = DEFAULT_COUNTRY_CODE): string | null {
  let s = String(raw ?? '').trim().replace(/[\s\-().  ]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  else if (s.startsWith('0')) s = countryCode + s.slice(1);
  else if (!s.startsWith('+') && /^\d{8,15}$/.test(s)) s = '+' + s;
  return /^\+[1-9]\d{6,14}$/.test(s) ? s : null;
}
