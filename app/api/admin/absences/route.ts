import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, callerAt, MANAGERS } from '@/lib/auth';
import { CatalogueError } from '@/lib/catalogue-admin';
import { markAbsent, clearAbsence } from '@/lib/overview';
import { logAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

async function act(req: Request, run: (clinicId: string, b: Record<string, unknown>, userId: string) => Promise<unknown>, status = 200) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b || typeof b !== 'object') return json({ error: 'invalid', message: 'Missing body' }, 400);
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return json({ error: 'not_found' }, 404);
    const actor = await callerAt(req, clinic.id);
    if (!actor) return json({ error: 'forbidden' }, 403);
    return json(await run(clinic.id, b, actor.userId), status);
  } catch (e) {
    if (e instanceof CatalogueError) return json({ error: 'invalid', message: e.message }, 400);
    return handleError(e);
  }
}

/** Mark a doctor absent for a day. */
export async function POST(req: Request) {
  return act(req, async (clinicId, b, userId) => {
    const row = await markAbsent(clinicId, b);
    await logAudit(clinicId, userId, 'absence.add', `marked a doctor absent on ${String(row.absence_date)}${row.reason ? ` (${row.reason})` : ''}`);
    return row;
  }, 201);
}

/** Remove an absence. */
export async function DELETE(req: Request) {
  return act(req, async (clinicId, b, userId) => {
    if (typeof b.id !== 'string') throw new CatalogueError('Missing id');
    const result = await clearAbsence(clinicId, b.id);
    await logAudit(clinicId, userId, 'absence.remove', 'removed a doctor absence');
    return result;
  });
}
