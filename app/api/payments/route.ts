import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, callerAt, RECEPTION, MANAGERS } from '@/lib/auth';
import { CatalogueError } from '@/lib/catalogue-admin';
import { recordPayment } from '@/lib/payments';

export const dynamic = 'force-dynamic';

/** Records a payment for one visit (reception and up), or a refund (owners and admins only). */
export async function POST(req: Request) {
  const denied = await requireStaff(req, RECEPTION);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b || typeof b !== 'object') return NextResponse.json({ error: 'invalid', message: 'Missing body' }, { status: 400, headers: noStore });
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    const actor = await callerAt(req, clinic.id);
    if (!actor) return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: noStore });
    const refund = b.kind === 'refund';
    const payment = await recordPayment(clinic.id, actor.userId, b, {
      refund,
      canRefund: MANAGERS.includes(actor.role),
    });
    return NextResponse.json({ payment }, { status: 201, headers: noStore });
  } catch (e) {
    if (e instanceof CatalogueError) return NextResponse.json({ error: 'invalid', message: e.message }, { status: 400, headers: noStore });
    return handleError(e);
  }
}
