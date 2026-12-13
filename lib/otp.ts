import 'server-only';
import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { db } from './supabase';

// Signed token: the server signs {phone, expiry} plus the code into a token the client holds.
// The code is never stored in plain text. Wrong guesses are counted in otp_attempts, keyed by a hash of the token.

const TTL_MS = 5 * 60_000;
export const MAX_ATTEMPTS = 5;

function secret(): string {
  const s = process.env.OTP_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!s) throw new Error('OTP_SECRET is not set');
  return s;
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

/**
 * Creates a code. `code` is for delivery on the server only; the route must never return it in production.
 * `devCode` is returned only outside production, so the modal can show it while testing.
 */
/**
 * The code is shown on screen outside production, or on a demo deployment that sets DEMO_SHOW_CODES=true.
 * Never set DEMO_SHOW_CODES on a deployment that holds real patient data: anyone could book with any phone number.
 */
export function showCodeOnScreen(): boolean {
  return process.env.NODE_ENV !== 'production' || process.env.DEMO_SHOW_CODES === 'true';
}

export function issueOtp(phone: string): { token: string; code: string; devCode?: string; expiresAt: number } {
  const code = String(randomInt(0, 10_000)).padStart(4, '0');
  const expiresAt = Date.now() + TTL_MS;
  const body = Buffer.from(JSON.stringify({ phone, exp: expiresAt })).toString('base64url');
  const sig = sign(`${body}.${code}`);
  return {
    token: `${body}.${sig}`,
    code,
    expiresAt,
    devCode: showCodeOnScreen() ? code : undefined,
  };
}

function signatureMatches(token: string, phone: string, code: string): boolean {
  const [body, sig] = token.split('.');
  if (!body || !sig || !/^\d{4}$/.test(code)) return false;
  let payload: { phone: string; exp: number };
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return false;
  }
  if (payload.phone !== phone || Date.now() > payload.exp) return false;
  const expected = Buffer.from(sign(`${body}.${code}`));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export type OtpCheck = 'ok' | 'wrong' | 'locked';

/**
 * Checks a code and counts every attempt, right or wrong. The count goes up in one database statement
 * (otp_register_attempt), so simultaneous guesses cannot read the same old count. The attempt that
 * reaches MAX_ATTEMPTS is refused, even with the right code.
 */
export async function checkOtp(token: string, phone: string, code: string): Promise<OtpCheck> {
  const key = createHash('sha256').update(token).digest('hex');
  const { data, error } = await db().rpc('otp_register_attempt', { p_hash: key });
  if (error) throw error;
  const attempts = Number(data);
  if (attempts > MAX_ATTEMPTS) return 'locked';
  if (signatureMatches(token, phone, code)) return attempts === MAX_ATTEMPTS ? 'locked' : 'ok';
  return attempts >= MAX_ATTEMPTS ? 'locked' : 'wrong';
}
