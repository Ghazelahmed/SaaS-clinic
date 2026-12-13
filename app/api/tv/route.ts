import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { tvSnapshot } from '@/lib/tv';

export const dynamic = 'force-dynamic';

/** Public, anonymised data for the lobby screen. Polled every few seconds. */
export async function GET(req: Request) {
  try {
    const clinic = await getClinicBySlug(new URL(req.url).searchParams.get('clinic') ?? '');
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    const snapshot = await tvSnapshot(clinic.id);
    return NextResponse.json(snapshot, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
