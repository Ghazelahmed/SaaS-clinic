import { NextResponse } from 'next/server';
import { db, getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, ALL_STAFF } from '@/lib/auth';
import { zonedToUtc, isValidDateString, todayIn } from '@/lib/time';

export const dynamic = 'force-dynamic';

/** Staff timeline: every booking for one clinic-local day, all doctors. */
export async function GET(req: Request) {
  const denied = await requireStaff(req, ALL_STAFF);
  if (denied) return denied;
  try {
    const sp = new URL(req.url).searchParams;
    const clinic = await getClinicBySlug(sp.get('clinic') ?? '');
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });

    const date = sp.get('date') || todayIn(clinic.timezone);
    if (!isValidDateString(date)) return NextResponse.json({ error: 'invalid' }, { status: 400, headers: noStore });

    const from = zonedToUtc(date, '00:00', clinic.timezone).toISOString();
    const to = new Date(zonedToUtc(date, '00:00', clinic.timezone).getTime() + 24 * 3600_000).toISOString();

    const { data, error } = await db()
      .from('appointments')
      .select('id, doctor_id, service_id, patient_name, patient_phone, status, starts_at, ends_at, source, patient_confirmed_at, modify_requested_at, services(name, name_fr, name_ar)')
      .eq('clinic_id', clinic.id)
      .gte('starts_at', from)
      .lt('starts_at', to)
      .order('starts_at', { ascending: true });
    if (error) throw error;

    return NextResponse.json({ date, appointments: data ?? [] }, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
