import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { db } from '@/lib/supabase';
import { requireStaff, staffScope, callerAt, ALL_STAFF, RECEPTION } from '@/lib/auth';
import { BookingError, cancelAppointment, setAppointmentStatus, freeSlotsForVisit, rescheduleAppointment } from '@/lib/bookings';

export const dynamic = 'force-dynamic';

/** Staff actions on a booking: cancel (triggers waitlist offers), check in, complete, no-show. */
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
      const { data: a } = await db().from('appointments').select('doctor_id').eq('id', id).eq('clinic_id', clinic.id).maybeSingle();
      if (!a || a.doctor_id !== scope.doctorId) {
        return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: noStore });
      }
    }
    if (b.action === 'cancel') {
      const result = await cancelAppointment(clinic.id, id);
      return NextResponse.json({ ok: true, ...result }, { headers: noStore });
    }
    if (b.action === 'slots' || b.action === 'move') {
      const actor = await callerAt(req, clinic.id);
      if (!actor || !RECEPTION.includes(actor.role)) return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: noStore });
      try {
        if (b.action === 'slots') {
          return NextResponse.json({ slots: await freeSlotsForVisit(clinic.id, id) }, { headers: noStore });
        }
        await rescheduleAppointment(clinic.id, id, String(b.startsAt ?? ''));
        return NextResponse.json({ ok: true }, { headers: noStore });
      } catch (e) {
        if (e instanceof BookingError) return NextResponse.json({ error: e.code, message: e.message }, { status: 409, headers: noStore });
        throw e;
      }
    }
    if (['check_in', 'complete', 'no_show'].includes(b.action)) {
      const map = { check_in: 'checked_in', complete: 'completed', no_show: 'no_show' } as const;
      await setAppointmentStatus(clinic.id, id, map[b.action as keyof typeof map]);
      return NextResponse.json({ ok: true }, { headers: noStore });
    }
    return NextResponse.json({ error: 'invalid' }, { status: 400, headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
