import { normalizePhone } from '@/lib/phone';
import { NextResponse } from 'next/server';
import { handleError, noStore } from '@/lib/http';
import { getClinicBySlug } from '@/lib/supabase';
import { joinWaitlist } from '@/lib/bookings';
import { checkOtp } from '@/lib/otp';
import { isLocale } from '@/lib/i18n/resolve';

export const dynamic = 'force-dynamic';

/** Public. Joins the waitlist for a doctor, service and day, after the phone is verified with a code. */
export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => null);
    if (!b) return NextResponse.json({ error: 'invalid' }, { status: 400, headers: noStore });

    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });

    const phone = normalizePhone(String(b.patientPhone ?? ''));
    if (!phone) {
      return NextResponse.json({ error: 'invalid', message: 'Phone must be E.164' }, { status: 400, headers: noStore });
    }

    const otp = await checkOtp(String(b.otpToken ?? ''), phone, String(b.otpCode ?? ''));
    if (otp === 'locked') {
      return NextResponse.json({ error: 'otp_locked', message: 'Too many wrong codes. Request a new code.' }, { status: 429, headers: noStore });
    }
    if (otp === 'wrong') {
      return NextResponse.json({ error: 'otp_invalid', message: 'Code is wrong or expired' }, { status: 401, headers: noStore });
    }

    const result = await joinWaitlist({
      clinicId: clinic.id,
      doctorId: String(b.doctorId ?? ''),
      serviceId: String(b.serviceId ?? ''),
      date: String(b.date ?? ''),
      patientName: String(b.patientName ?? ''),
      patientPhone: phone,
      locale: isLocale(b.locale) ? b.locale : 'en',
    });
    return NextResponse.json(result, { status: result.alreadyWaiting ? 200 : 201, headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
