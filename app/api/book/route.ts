import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { createBooking } from '@/lib/bookings';
import { checkOtp } from '@/lib/otp';
import { isLocale } from '@/lib/i18n/resolve';

export const dynamic = 'force-dynamic';

interface BookBody {
  clinic: string;
  doctorId: string;
  serviceId: string;
  date: string;
  startsAt: string;
  patientName: string;
  patientPhone: string;
  notes?: string;
  otpToken: string;
  otpCode: string;
  locale?: string;
}

export async function POST(req: Request) {
  try {
    const b = (await req.json().catch(() => null)) as BookBody | null;
    if (!b) return NextResponse.json({ error: 'invalid' }, { status: 400, headers: noStore });

    const otp = await checkOtp(b.otpToken, b.patientPhone, b.otpCode);
    if (otp === 'locked') {
      return NextResponse.json({ error: 'otp_locked', message: 'Too many wrong codes. Request a new code.' }, { status: 429, headers: noStore });
    }
    if (otp === 'wrong') {
      return NextResponse.json({ error: 'otp_invalid', message: 'Code is wrong or expired' }, { status: 401, headers: noStore });
    }

    const clinic = await getClinicBySlug(b.clinic);
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });

    const appt = await createBooking({
      clinicId: clinic.id,
      doctorId: b.doctorId,
      serviceId: b.serviceId,
      date: b.date,
      startsAt: b.startsAt,
      patientName: b.patientName,
      patientPhone: b.patientPhone,
      notes: b.notes,
      source: 'online',
      locale: isLocale(b.locale) ? b.locale : 'en',
    });

    return NextResponse.json(
      {
        appointmentId: appt.id,
        startsAt: appt.starts_at,
        endsAt: appt.ends_at,
        doctorName: appt.doctorName,
        serviceName: appt.serviceName,
        timezone: appt.timezone,
      },
      { status: 201, headers: noStore },
    );
  } catch (e) {
    return handleError(e);
  }
}
