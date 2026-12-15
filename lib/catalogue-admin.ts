import 'server-only';
import { db } from './supabase';
import { checkDoctor, checkService, checkDepartment } from './catalogue';

export class CatalogueError extends Error {}

function assertOk<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw res.error;
  return res.data;
}

/** Everything the admin catalogue screen edits, including inactive rows. */
export async function listCatalogue(clinicId: string) {
  const departments = assertOk(await db()
    .from('departments').select('id, name, code, name_fr, name_ar').eq('clinic_id', clinicId).order('name'));
  const doctors = assertOk(await db()
    .from('doctors')
    .select('id, full_name, room, department_id, slot_minutes, active, working_hours, speciality')
    .eq('clinic_id', clinicId).order('full_name'));
  const services = assertOk(await db()
    .from('services')
    .select('id, name, name_fr, name_ar, department_id, duration_minutes, price_cents, currency, active')
    .eq('clinic_id', clinicId).order('name'));
  const { data: clinic } = await db().from('clinics').select('currency').eq('id', clinicId).single();
  return { departments, doctors, services, currency: (clinic?.currency as string | undefined) ?? 'DZD' };
}

/** The department must belong to this clinic. The database also enforces it, but this gives a clear message. */
async function requireDepartment(clinicId: string, departmentId: string) {
  const { data } = await db().from('departments').select('id').eq('id', departmentId).eq('clinic_id', clinicId).maybeSingle();
  if (!data) throw new CatalogueError('That department does not belong to this clinic');
}

/** Turns database duplicate and in-use errors into messages a person can act on. */
function friendly(error: unknown): never {
  const code = (error as { code?: string })?.code;
  if (code === '23505') throw new CatalogueError('That name or code already exists at this clinic');
  if (code === '23503') throw new CatalogueError('This is still used by other records. Deactivate it instead.');
  throw error;
}

export async function saveDoctor(clinicId: string, id: string | null, raw: Record<string, unknown>) {
  const v = checkDoctor(raw);
  if (!v.ok) throw new CatalogueError(v.error);
  await requireDepartment(clinicId, v.value.department_id);
  const q = id
    ? db().from('doctors').update(v.value).eq('id', id).eq('clinic_id', clinicId).select().single()
    : db().from('doctors').insert({ ...v.value, clinic_id: clinicId }).select().single();
  const { data, error } = await q;
  if (error) friendly(error);
  return data;
}

export async function saveService(clinicId: string, id: string | null, raw: Record<string, unknown>) {
  const v = checkService(raw);
  if (!v.ok) throw new CatalogueError(v.error);
  await requireDepartment(clinicId, v.value.department_id);
  // The price unit is set once for the clinic, never per service.
  const { data: clinic } = await db().from('clinics').select('currency').eq('id', clinicId).single();
  const row = { ...v.value, currency: (clinic?.currency as string | undefined) ?? 'DZD' };
  const q = id
    ? db().from('services').update(row).eq('id', id).eq('clinic_id', clinicId).select().single()
    : db().from('services').insert({ ...row, clinic_id: clinicId }).select().single();
  const { data, error } = await q;
  if (error) friendly(error);
  return data;
}

export async function saveDepartment(clinicId: string, id: string | null, raw: Record<string, unknown>) {
  const v = checkDepartment(raw);
  if (!v.ok) throw new CatalogueError(v.error);
  const q = id
    ? db().from('departments').update(v.value).eq('id', id).eq('clinic_id', clinicId).select().single()
    : db().from('departments').insert({ ...v.value, clinic_id: clinicId }).select().single();
  const { data, error } = await q;
  if (error) friendly(error);
  return data;
}

async function countVisits(column: 'doctor_id' | 'service_id', id: string, clinicId: string) {
  const { count, error } = await db()
    .from('appointments').select('id', { count: 'exact', head: true })
    .eq('clinic_id', clinicId).eq(column, id);
  if (error) throw error;
  return count ?? 0;
}

/**
 * Deletes a doctor. A doctor with visits is deactivated instead, so the visit history stays intact.
 * Deleting is refused while a login is still linked to the doctor.
 */
export async function removeDoctor(clinicId: string, id: string) {
  const visits = await countVisits('doctor_id', id, clinicId);
  if (visits > 0) {
    assertOk(await db().from('doctors').update({ active: false }).eq('id', id).eq('clinic_id', clinicId).select().single());
    return { deleted: false, message: `This doctor has ${visits} visits, so they were deactivated instead of deleted. Their history is kept.` };
  }
  const { count } = await db().from('staff_members').select('id', { count: 'exact', head: true }).eq('doctor_id', id);
  if (count) throw new CatalogueError('Unlink this doctor from their staff account first (Staff accounts section)');
  const { error } = await db().from('doctors').delete().eq('id', id).eq('clinic_id', clinicId);
  if (error) friendly(error);
  return { deleted: true, message: 'Doctor deleted.' };
}

/** Deletes a service. A service with visits is deactivated instead. */
export async function removeService(clinicId: string, id: string) {
  const visits = await countVisits('service_id', id, clinicId);
  if (visits > 0) {
    assertOk(await db().from('services').update({ active: false }).eq('id', id).eq('clinic_id', clinicId).select().single());
    return { deleted: false, message: `This service has ${visits} visits, so it was deactivated instead of deleted.` };
  }
  const { error } = await db().from('services').delete().eq('id', id).eq('clinic_id', clinicId);
  if (error) friendly(error);
  return { deleted: true, message: 'Service deleted.' };
}

/** Deletes a department only when no doctor or service still belongs to it. */
export async function removeDepartment(clinicId: string, id: string) {
  const [{ count: doctors }, { count: services }] = await Promise.all([
    db().from('doctors').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).eq('department_id', id),
    db().from('services').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId).eq('department_id', id),
  ]);
  if ((doctors ?? 0) + (services ?? 0) > 0) {
    throw new CatalogueError('Move or delete this department\'s doctors and services first');
  }
  const { error } = await db().from('departments').delete().eq('id', id).eq('clinic_id', clinicId);
  if (error) friendly(error);
  return { deleted: true, message: 'Department deleted.' };
}
