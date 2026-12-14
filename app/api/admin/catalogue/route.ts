import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, callerAt, MANAGERS } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import {
  CatalogueError, listCatalogue, saveDoctor, saveService, saveDepartment,
  removeDoctor, removeService, removeDepartment,
} from '@/lib/catalogue-admin';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });
const bad = (message: string) => json({ error: 'invalid', message }, 400);

/** Departments, doctors and services for the admin catalogue screen. Owners and admins only. */
export async function GET(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const clinic = await getClinicBySlug(new URL(req.url).searchParams.get('clinic') ?? '');
    if (!clinic) return json({ error: 'not_found' }, 404);
    return json(await listCatalogue(clinic.id));
  } catch (e) {
    return handleError(e);
  }
}

/** Create (no id) or update (with id) a department, doctor or service. */
export async function POST(req: Request) {
  return save(req, false);
}

export async function PATCH(req: Request) {
  return save(req, true);
}

async function save(req: Request, isUpdate: boolean) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b || typeof b.values !== 'object' || b.values === null) return bad('Missing values');
    if (isUpdate && typeof b.id !== 'string') return bad('Missing id');
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return json({ error: 'not_found' }, 404);

    const id = isUpdate ? String(b.id) : null;
    const row =
      b.kind === 'department' ? await saveDepartment(clinic.id, id, b.values) :
      b.kind === 'doctor' ? await saveDoctor(clinic.id, id, b.values) :
      b.kind === 'service' ? await saveService(clinic.id, id, b.values) :
      null;
    if (!row) return bad('Unknown kind');
    const actor = await callerAt(req, clinic.id);
    const label = String((b.values as Record<string, unknown>).name ?? (b.values as Record<string, unknown>).full_name ?? '');
    await logAudit(clinic.id, actor?.userId ?? null, `${String(b.kind)}.${isUpdate ? 'update' : 'add'}`,
      `${isUpdate ? 'updated' : 'added'} ${String(b.kind)} ${label}`.trim());
    return json({ row }, isUpdate ? 200 : 201);
  } catch (e) {
    if (e instanceof CatalogueError) return bad(e.message);
    return handleError(e);
  }
}

/** Deletes a department, doctor or service. Doctors and services with visits are deactivated instead. */
export async function DELETE(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b || typeof b.id !== 'string') return bad('Missing id');
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return json({ error: 'not_found' }, 404);
    const result =
      b.kind === 'department' ? await removeDepartment(clinic.id, b.id) :
      b.kind === 'doctor' ? await removeDoctor(clinic.id, b.id) :
      b.kind === 'service' ? await removeService(clinic.id, b.id) :
      null;
    if (!result) return bad('Unknown kind');
    const actor = await callerAt(req, clinic.id);
    await logAudit(clinic.id, actor?.userId ?? null, `${String(b.kind)}.remove`, `removed ${String(b.kind)}`);
    return json(result);
  } catch (e) {
    if (e instanceof CatalogueError) return bad(e.message);
    return handleError(e);
  }
}
