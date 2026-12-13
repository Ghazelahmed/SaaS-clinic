import { NextResponse } from 'next/server';
import { db, getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { computeSlots, type WorkingHours } from '@/lib/slots';
import { isValidDateString } from '@/lib/time';
import { sanitizeSettings } from '@/lib/settings';

export const dynamic = 'force-dynamic';

/** Live availability for one doctor, one service, one day (clinic-local date). */
export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const date = sp.get('date') ?? '';
    const doctorId = sp.get('doctorId') ?? '';
    const serviceId = sp.get('serviceId') ?? '';
    const clinic = await getClinicBySlug(sp.get('clinic') ?? '');
    if (!clinic || !isValidDateString(date)) {
      return NextResponse.json({ error: 'invalid' }, { status: 400, headers: noStore });
    }

    const [{ data: doctor }, { data: service }] = await Promise.all([
      db().from('doctors').select('id, working_hours, slot_minutes').eq('id', doctorId).eq('clinic_id', clinic.id).eq('active', true).maybeSingle(),
      db().from('services').select('duration_minutes').eq('id', serviceId).eq('clinic_id', clinic.id).eq('active', true).maybeSingle(),
    ]);
    if (!doctor || !service) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });

    // Pull a padded window so bookings that span midnight in the clinic timezone are included.
    const base = Date.parse(`${date}T00:00:00Z`);
    const { data: booked, error } = await db()
      .from('appointments')
      .select('starts_at, ends_at')
      .eq('doctor_id', doctor.id)
      .not('status', 'in', '(canceled,no_show)')
      .gte('starts_at', new Date(base - 26 * 3600_000).toISOString())
      .lt('starts_at', new Date(base + 50 * 3600_000).toISOString());
    if (error) throw error;

    const slots = computeSlots({
      date,
      timezone: clinic.timezone,
      workingHours: (doctor.working_hours ?? {}) as WorkingHours,
      slotMinutes: doctor.slot_minutes,
      durationMinutes: service.duration_minutes,
      booked: (booked ?? []).map((b) => ({ startsAt: new Date(b.starts_at), endsAt: new Date(b.ends_at) })),
      now: new Date(),
      minLeadMinutes: sanitizeSettings(clinic.settings).booking.minLeadMinutes,
    });

    return NextResponse.json({ date, slots }, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
