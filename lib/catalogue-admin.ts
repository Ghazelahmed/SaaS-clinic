import 'server-only';
import { db } from './supabase';
import { checkDoctor, checkService } from './catalogue';

export class CatalogueError extends Error {}

function assertOk<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw res.error;
  return res.data;
}

/** Everything the admin catalogue screen edits, including inactive rows. */
export async function listCatalogue(clinicId: string) {
  const departments = assertOk(await db()
    .from('departments').select('id, name, code').eq('clinic_id', clinicId).order('name'));
  const doctors = assertOk(await db()
    .from('doctors')
    .select('id, full_name, room, department_id, slot_minutes, active, working_hours')
    .eq('clinic_id', clinicId).order('full_name'));
  const services = assertOk(await db()
    .from('services')
    .select('id, name, department_id, duration_minutes, price_cents, currency, active')
    .eq('clinic_id', clinicId).order('name'));
  return { departments, doctors, services };
}

/** The department must belong to this clinic. The database also enforces it, but this gives a clear message. */
async function requireDepartment(clinicId: string, departmentId: string) {
  const { data } = await db().from('departments').select('id').eq('id', departmentId).eq('clinic_id', clinicId).maybeSingle();
  if (!data) throw new CatalogueError('That department does not belong to this clinic');
}

export async function saveDoctor(clinicId: string, id: string | null, raw: Record<string, unknown>) {
  const v = checkDoctor(raw);
  if (!v.ok) throw new CatalogueError(v.error);
  await requireDepartment(clinicId, v.value.department_id);
  if (id) {
    return assertOk(await db().from('doctors').update(v.value).eq('id', id).eq('clinic_id', clinicId).select().single());
  }
  return assertOk(await db().from('doctors').insert({ ...v.value, clinic_id: clinicId }).select().single());
}

export async function saveService(clinicId: string, id: string | null, raw: Record<string, unknown>) {
  const v = checkService(raw);
  if (!v.ok) throw new CatalogueError(v.error);
  await requireDepartment(clinicId, v.value.department_id);
  if (id) {
    return assertOk(await db().from('services').update(v.value).eq('id', id).eq('clinic_id', clinicId).select().single());
  }
  return assertOk(await db().from('services').insert({ ...v.value, clinic_id: clinicId }).select().single());
}
