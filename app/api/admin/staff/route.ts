import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, callerAt, MANAGERS } from '@/lib/auth';
import { CatalogueError } from '@/lib/catalogue-admin';
import { listStaff, createStaff, assignLogin, updateStaff, removeStaff } from '@/lib/clinic-admin';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** Everyone listed for this clinic. Owners and admins only. */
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
async function act(req: Request, status: number, run: (clinicId: string, actor: { userId: string; role: 'owner' | 'admin' | 'receptionist' | 'doctor' }, b: Record<string, unknown>) => Promise<unknown>) {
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

/** Adds a person by name, optionally with a login. With row_id, gives a login to someone already listed. */
export async function POST(req: Request) {
  return act(req, 201, (clinicId, actor, b) => {
    const values = (b.values ?? {}) as Record<string, unknown>;
    if (typeof b.row_id === 'string') return assignLogin(clinicId, actor, { ...values, row_id: b.row_id });
    return createStaff(clinicId, actor, values);
  });
}

export async function PATCH(req: Request) {
  return act(req, 200, (clinicId, actor, b) => {
    if (typeof b.id !== 'string') throw new CatalogueError('Missing id');
    return updateStaff(clinicId, actor, b.id, (b.values ?? {}) as Record<string, unknown>);
  });
}

export async function DELETE(req: Request) {
  return act(req, 200, (clinicId, actor, b) => {
    if (typeof b.id !== 'string') throw new CatalogueError('Missing id');
    return removeStaff(clinicId, actor, b.id);
  });
}
