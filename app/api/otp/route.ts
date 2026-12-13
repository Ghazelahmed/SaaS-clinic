import { normalizePhone } from '@/lib/phone';
import { NextResponse } from 'next/server';
import { issueOtp, showCodeOnScreen } from '@/lib/otp';
import { handleError, noStore } from '@/lib/http';
import { db } from '@/lib/supabase';
import { sendOtp } from '@/lib/notify';
import { isLocale } from '@/lib/i18n/resolve';

export const dynamic = 'force-dynamic';

const WINDOW_MS = 10 * 60_000;
const MAX_PER_PHONE = 5;
const MAX_PER_IP = 20;

/** First address in X-Forwarded-For. Only trust this behind a proxy that sets the header. */
function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return fwd || req.headers.get('x-real-ip') || 'unknown';
}

/**
 * Sends a 4-digit verification code.
 * Production: the code goes only to the patient, by WhatsApp (approved template) or SMS. If neither
 * delivers, the request fails with 503 and no token is issued.
 * Development: the code is also returned so the booking modal can show it.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const phone = normalizePhone(String(body.phone ?? ''));
    if (!phone) {
      return NextResponse.json({ error: 'invalid', message: 'Phone must be E.164' }, { status: 400, headers: noStore });
    }

    const since = new Date(Date.now() - WINDOW_MS).toISOString();
    const ip = clientIp(req);

    const { count: byPhone, error: phoneErr } = await db()
      .from('otp_requests').select('id', { count: 'exact', head: true })
      .eq('phone', phone).gte('created_at', since);
    if (phoneErr) throw phoneErr;

    const { count: byIp, error: ipErr } = await db()
      .from('otp_requests').select('id', { count: 'exact', head: true })
      .eq('ip', ip).gte('created_at', since);
    if (ipErr) throw ipErr;

    if ((byPhone ?? 0) >= MAX_PER_PHONE || (byIp ?? 0) >= MAX_PER_IP) {
      return NextResponse.json(
        { error: 'rate_limited', message: 'Too many codes requested. Try again in a few minutes.' },
        { status: 429, headers: noStore },
      );
    }
    const { error: insErr } = await db().from('otp_requests').insert({ phone, ip });
    if (insErr) throw insErr;

    const { token, code, devCode, expiresAt } = issueOtp(phone);

    if (process.env.NODE_ENV === 'production') {
      const lang = isLocale(body.locale) ? body.locale : 'en';
      const channel = await sendOtp(phone, code, lang);
      if (!channel && !showCodeOnScreen()) {
        return NextResponse.json(
          { error: 'otp_unavailable', message: 'We could not send the code. Please try again shortly.' },
          { status: 503, headers: noStore },
        );
      }
      return NextResponse.json({ token, expiresAt, channel, devCode }, { headers: noStore });
    }

    return NextResponse.json({ token, expiresAt, devCode }, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
