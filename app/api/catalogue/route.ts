import { NextResponse } from 'next/server';
import { db, getClinicBySlug } from '@/lib/supabase';
import { handleError } from '@/lib/http';
import { sanitizeSettings } from '@/lib/settings';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const slug = new URL(req.url).searchParams.get('clinic') ?? '';
    const clinic = await getClinicBySlug(slug);
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const [departments, doctors, services] = await Promise.all([
      db().from('departments').select('id, name, code, name_fr, name_ar').eq('clinic_id', clinic.id).order('name'),
      db().from('doctors').select('id, department_id, full_name, room, slot_minutes').eq('clinic_id', clinic.id).eq('active', true).order('full_name'),
      db().from('services').select('id, department_id, name, name_fr, name_ar, duration_minutes, price_cents, currency').eq('clinic_id', clinic.id).eq('active', true).order('name'),
    ]);
    if (departments.error) throw departments.error;
    if (doctors.error) throw doctors.error;
    if (services.error) throw services.error;

    return NextResponse.json({
      clinic: { id: clinic.id, slug: clinic.slug, name: clinic.name, timezone: clinic.timezone, phone: clinic.phone },
      booking: sanitizeSettings(clinic.settings).booking,
      departments: departments.data,
      doctors: doctors.data,
      services: services.data,
    });
  } catch (e) {
    return handleError(e);
  }
}
