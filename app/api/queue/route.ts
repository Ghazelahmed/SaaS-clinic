import { isPriority } from '@/lib/priority';
import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, ALL_STAFF } from '@/lib/auth';
import { issueWalkInTicket, listTodayQueue } from '@/lib/queue';
import { BookingError } from '@/lib/bookings';

export const dynamic = 'force-dynamic';

async function resolveClinic(slug: string) {
  const clinic = await getClinicBySlug(slug);
  if (!clinic) throw new BookingError('not_found', 'Clinic not found');
  return clinic;
}

/** Today's live queue (staff). */
export async function GET(req: Request) {
  const denied = await requireStaff(req, ALL_STAFF);
  if (denied) return denied;
  try {
    const clinic = await resolveClinic(new URL(req.url).searchParams.get('clinic') ?? '');
    return NextResponse.json({ tickets: await listTodayQueue(clinic.id) }, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}

/** 10-second walk-in: issues a numbered ticket and returns print data. */
export async function POST(req: Request) {
  const denied = await requireStaff(req, ALL_STAFF);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b) return NextResponse.json({ error: 'invalid' }, { status: 400, headers: noStore });
    const clinic = await resolveClinic(String(b.clinic ?? ''));
    const ticket = await issueWalkInTicket({
      clinicId: clinic.id,
      departmentId: String(b.departmentId ?? ''),
      doctorId: b.doctorId ? String(b.doctorId) : null,
      patientName: String(b.patientName ?? ''),
      patientIdNumber: String(b.patientIdNumber ?? ''),
      patientAge: b.patientAge ?? '',
      patientPhone: b.patientPhone ? String(b.patientPhone) : null,
      priority: isPriority(b.priority) ? b.priority : 'normal',
    });
    return NextResponse.json({ ticket }, { status: 201, headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
