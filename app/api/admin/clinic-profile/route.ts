import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, callerAt, MANAGERS } from '@/lib/auth';
import { CatalogueError } from '@/lib/catalogue-admin';
import { getProfile, saveProfile } from '@/lib/clinic-admin';
import { logAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/** Clinic name, logo and phone. Owners and admins only. */
export async function GET(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const clinic = await getClinicBySlug(new URL(req.url).searchParams.get('clinic') ?? '');
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    return NextResponse.json(await getProfile(clinic.id), { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}

export async function PATCH(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b || typeof b.values !== 'object' || b.values === null) {
      return NextResponse.json({ error: 'invalid', message: 'Missing values' }, { status: 400, headers: noStore });
    }
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    if (!(await callerAt(req, clinic.id))) return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: noStore });
    const saved = await saveProfile(clinic.id, b.values);
    const actor = await callerAt(req, clinic.id);
    await logAudit(clinic.id, actor?.userId ?? null, 'clinic.update', `updated clinic details (currency ${String(saved?.currency ?? '')})`);
    return NextResponse.json(saved, { headers: noStore });
  } catch (e) {
    if (e instanceof CatalogueError) return NextResponse.json({ error: 'invalid', message: e.message }, { status: 400, headers: noStore });
    return handleError(e);
  }
}
