import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { db } from '@/lib/supabase';
import { requireStaff, staffScope, ALL_STAFF } from '@/lib/auth';
import { applyTicketAction, type TicketAction } from '@/lib/queue';

export const dynamic = 'force-dynamic';

const ACTIONS: TicketAction[] = ['call', 'start', 'arrive', 'complete', 'no_show'];

/** Reception and doctor controls: Call, Arrived, Start, Complete, No-show. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireStaff(req, ALL_STAFF);
  if (denied) return denied;
  try {
    const { id } = await params;
    const b = await req.json().catch(() => ({}));
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    const scope = await staffScope(req, clinic.id);
    if (scope?.restricted) {
      const { data: t } = await db().from('queue_tickets').select('doctor_id').eq('id', id).eq('clinic_id', clinic.id).maybeSingle();
      if (!t || (t.doctor_id !== null && t.doctor_id !== scope.doctorId)) {
        return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: noStore });
      }
    }
    if (!ACTIONS.includes(b.action)) return NextResponse.json({ error: 'invalid' }, { status: 400, headers: noStore });
    await applyTicketAction(clinic.id, id, b.action);
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
