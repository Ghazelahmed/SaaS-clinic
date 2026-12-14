import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, callerAt, RECEPTION } from '@/lib/auth';
import { CatalogueError } from '@/lib/catalogue-admin';
import { cashDrawer, closeCash } from '@/lib/cash';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** The signed-in person's cash today, and their drawer closes. Owners, admins and receptionists. */
export async function GET(req: Request) {
  const denied = await requireStaff(req, RECEPTION);
  if (denied) return denied;
  try {
    const clinic = await getClinicBySlug(new URL(req.url).searchParams.get('clinic') ?? '');
    if (!clinic) return json({ error: 'not_found' }, 404);
    const actor = await callerAt(req, clinic.id);
    if (!actor) return json({ error: 'forbidden' }, 403);
    return json(await cashDrawer(clinic, actor.userId));
  } catch (e) {
    return handleError(e);
  }
}

/** Records the count of the drawer. Expected cash is calculated on the server. */
export async function POST(req: Request) {
  const denied = await requireStaff(req, RECEPTION);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b || typeof b !== 'object') return json({ error: 'invalid', message: 'Missing body' }, 400);
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return json({ error: 'not_found' }, 404);
    const actor = await callerAt(req, clinic.id);
    if (!actor) return json({ error: 'forbidden' }, 403);
    return json({ close: await closeCash(clinic, actor.userId, b) }, 201);
  } catch (e) {
    if (e instanceof CatalogueError) return json({ error: 'invalid', message: e.message }, 400);
    return handleError(e);
  }
}
