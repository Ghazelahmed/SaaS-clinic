import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, MANAGERS } from '@/lib/auth';
import { buildPatientLedger } from '@/lib/patient-ledger';
import { db } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

/** Patient history and balances. Owners and admins only. */
export async function GET(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const clinic = await getClinicBySlug(new URL(req.url).searchParams.get('clinic') ?? '');
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    const [patients, { data: row }] = await Promise.all([
      buildPatientLedger(clinic.id),
      db().from('clinics').select('currency').eq('id', clinic.id).single(),
    ]);
    return NextResponse.json({ patients, currency: (row?.currency as string | undefined) ?? 'DZD' }, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
