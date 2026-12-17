import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, RECEPTION } from '@/lib/auth';
import { broadcastDelay } from '@/lib/bookings';

export const dynamic = 'force-dynamic';

/** "Broadcast Delay (+15m / +30m)": SMS or email notice to every patient still scheduled today. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireStaff(req, RECEPTION);
  if (denied) return denied;
  try {
    const { id } = await params;
    const b = await req.json().catch(() => ({}));
    const minutes = Number(b.minutes);
    if (![15, 30].includes(minutes)) return NextResponse.json({ error: 'invalid' }, { status: 400, headers: noStore });
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    const result = await broadcastDelay(clinic.id, id, minutes);
    return NextResponse.json({ ok: true, ...result }, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
