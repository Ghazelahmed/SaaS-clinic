import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, staffScope, ALL_STAFF } from '@/lib/auth';
import { callNextForDoctor } from '@/lib/queue';

export const dynamic = 'force-dynamic';

/** Doctor workspace: "Call Next Patient". Updates the lobby TV and sends the WhatsApp alert. */
export async function POST(req: Request) {
  const denied = await requireStaff(req, ALL_STAFF);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => ({}));
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    const doctorId = String(b.doctorId ?? '');
    const scope = await staffScope(req, clinic.id);
    if (scope?.restricted && doctorId !== scope.doctorId) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: noStore });
    }
    const ticket = await callNextForDoctor(clinic.id, doctorId);
    return NextResponse.json({ ticket }, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
