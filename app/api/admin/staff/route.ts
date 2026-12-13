import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, callerAt, MANAGERS } from '@/lib/auth';
import { CatalogueError } from '@/lib/catalogue-admin';
import { listStaff, createStaff, updateStaff, removeStaff } from '@/lib/clinic-admin';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** Staff logins for this clinic. Owners and admins only. */
export async function GET(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const clinic = await getClinicBySlug(new URL(req.url).searchParams.get('clinic') ?? '');
    if (!clinic) return json({ error: 'not_found' }, 404);
    return json({ staff: await listStaff(clinic.id) });
  } catch (e) {
    return handleError(e);
  }
}

/** Shared wrapper: checks the caller, finds the clinic, runs the action, maps errors. */
async function act(req: Request, run: (clinicId: string, actor: { userId: string; role: 'owner' | 'admin' | 'receptionist' | 'doctor' }, b: Record<string, unknown>) => Promise<unknown>, status = 200) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b || typeof b !== 'object') return json({ error: 'invalid', message: 'Missing body' }, 400);
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return json({ error: 'not_found' }, 404);
    const actor = await callerAt(req, clinic.id);
    if (!actor) return json({ error: 'forbidden' }, 403);
    return json(await run(clinic.id, actor, b), status);
  } catch (e) {
    if (e instanceof CatalogueError) return json({ error: 'invalid', message: e.message }, 400);
    return handleError(e);
  }
}

export async function POST(req: Request) {
  return act(req, (clinicId, actor, b) => createStaff(clinicId, actor, (b.values ?? {}) as Record<string, unknown>), 201);
}

export async function PATCH(req: Request) {
  return act(req, (clinicId, actor, b) => {
    if (typeof b.user_id !== 'string') throw new CatalogueError('Missing user_id');
    return updateStaff(clinicId, actor, b.user_id, (b.values ?? {}) as Record<string, unknown>);
  });
}

export async function DELETE(req: Request) {
  return act(req, (clinicId, actor, b) => {
    if (typeof b.user_id !== 'string') throw new CatalogueError('Missing user_id');
    return removeStaff(clinicId, actor, b.user_id);
  });
}
