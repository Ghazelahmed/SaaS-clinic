import { normalizePhone } from '@/lib/phone';
import { NextResponse } from 'next/server';
import { handleError, noStore } from '@/lib/http';
import { getClinicBySlug } from '@/lib/supabase';
import { requireStaff, MANAGERS } from '@/lib/auth';
import { anonymisePatient, PrivacyError } from '@/lib/privacy';

export const dynamic = 'force-dynamic';

/** Owners and admins only. The body must include confirm: "DELETE" so it cannot run by accident. */
export async function POST(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b) return NextResponse.json({ error: 'invalid' }, { status: 400, headers: noStore });
    if (b.confirm !== 'DELETE') {
      return NextResponse.json({ error: 'invalid', message: 'Type DELETE to confirm' }, { status: 400, headers: noStore });
    }
    const phone = normalizePhone(String(b.phone ?? ''));
    if (!phone) {
      return NextResponse.json({ error: 'invalid', message: 'Phone must be E.164' }, { status: 400, headers: noStore });
    }
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    const counts = await anonymisePatient(clinic.id, phone);
    return NextResponse.json({ done: true, ...counts }, { headers: noStore });
  } catch (e) {
    if (e instanceof PrivacyError) {
      return NextResponse.json({ error: 'upcoming_visits', message: e.message }, { status: 409, headers: noStore });
    }
    return handleError(e);
  }
}
