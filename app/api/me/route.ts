import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, callerAt, ALL_STAFF } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** The signed-in person's role at this clinic. Used to decide which navigation to show. */
export async function GET(req: Request) {
  const denied = await requireStaff(req, ALL_STAFF);
  if (denied) return denied;
  try {
    const clinic = await getClinicBySlug(new URL(req.url).searchParams.get('clinic') ?? '');
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    const actor = await callerAt(req, clinic.id);
    if (!actor) return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: noStore });
    return NextResponse.json({ role: actor.role }, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
