import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, MANAGERS } from '@/lib/auth';
import { getClinicSettings, updateClinicSettings } from '@/lib/clinic-settings';

export const dynamic = 'force-dynamic';

/** Read the clinic's display settings (staff only). */
export async function GET(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const clinic = await getClinicBySlug(new URL(req.url).searchParams.get('clinic') ?? '');
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    return NextResponse.json({ settings: await getClinicSettings(clinic.id) }, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}

/** Save a partial update. Unknown keys and out-of-range values are dropped or clamped. */
export async function PATCH(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b) return NextResponse.json({ error: 'invalid' }, { status: 400, headers: noStore });
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    const settings = await updateClinicSettings(clinic.id, b.patch);
    return NextResponse.json({ settings }, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
