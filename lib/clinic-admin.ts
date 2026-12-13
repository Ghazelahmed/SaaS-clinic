import 'server-only';
import { db } from './supabase';
import { CatalogueError } from './catalogue-admin';
import type { StaffRole } from './auth';

const ROLES: StaffRole[] = ['owner', 'admin', 'receptionist', 'doctor'];
const MANAGER_ROLES: StaffRole[] = ['owner', 'admin'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 10;

export interface Actor { userId: string; role: StaffRole }

function assertOk<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw res.error;
  return res.data;
}

/* ---------- Clinic profile ---------- */

export async function getProfile(clinicId: string) {
  return assertOk(await db().from('clinics').select('name, logo_url, phone').eq('id', clinicId).single());
}

export async function saveProfile(clinicId: string, raw: Record<string, unknown>) {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name.length < 2 || name.length > 120) throw new CatalogueError('Clinic name must be 2 to 120 characters');

  const logo = typeof raw.logo_url === 'string' ? raw.logo_url.trim() : '';
  if (logo && !/^https:\/\/\S+$/.test(logo)) throw new CatalogueError('The logo must be an https:// web address, or left empty');

  const phone = typeof raw.phone === 'string' ? raw.phone.trim() : '';
  if (phone && !/^\+[1-9]\d{6,14}$/.test(phone)) throw new CatalogueError('Phone must be in international format, for example +213555123456');

  return assertOk(await db()
    .from('clinics')
    .update({ name, logo_url: logo || null, phone: phone || null })
    .eq('id', clinicId)
    .select('name, logo_url, phone')
    .single());
}

/* ---------- Staff ---------- */

function checkRole(raw: Record<string, unknown>) {
  const role = raw.role;
  if (typeof role !== 'string' || !ROLES.includes(role as StaffRole)) throw new CatalogueError('Choose a valid role');
  const doctorId = role === 'doctor' && typeof raw.doctor_id === 'string' ? raw.doctor_id : null;
  if (role === 'doctor' && !doctorId) throw new CatalogueError('A doctor login must be linked to a doctor');
  return { role: role as StaffRole, doctor_id: doctorId };
}

async function requireDoctor(clinicId: string, doctorId: string) {
  const { data } = await db().from('doctors').select('id').eq('id', doctorId).eq('clinic_id', clinicId).maybeSingle();
  if (!data) throw new CatalogueError('That doctor does not belong to this clinic');
}

/** Only owners can grant or change owner access. */
function assertCanGrant(actor: Actor, role: StaffRole) {
  if (role === 'owner' && actor.role !== 'owner') throw new CatalogueError('Only an owner can give owner access');
}

/** The clinic must keep at least one owner or admin, so nobody locks everyone out. */
async function assertManagerRemains(clinicId: string, exceptUserId: string) {
  const { count, error } = await db()
    .from('staff_members')
    .select('user_id', { count: 'exact', head: true })
    .eq('clinic_id', clinicId)
    .in('role', MANAGER_ROLES)
    .neq('user_id', exceptUserId);
  if (error) throw error;
  if (!count) throw new CatalogueError('The clinic needs at least one owner or admin');
}

export async function listStaff(clinicId: string) {
  const rows = assertOk(await db()
    .from('staff_members')
    .select('user_id, role, doctor_id')
    .eq('clinic_id', clinicId));
  const staff = await Promise.all((rows ?? []).map(async (r) => {
    const { data } = await db().auth.admin.getUserById(r.user_id);
    return { user_id: r.user_id, email: data.user?.email ?? '(unknown)', role: r.role, doctor_id: r.doctor_id };
  }));
  return staff.sort((a, b) => a.email.localeCompare(b.email));
}

export async function createStaff(clinicId: string, actor: Actor, raw: Record<string, unknown>) {
  const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email)) throw new CatalogueError('Enter a valid email address');
  const password = typeof raw.password === 'string' ? raw.password : '';
  if (password.length < MIN_PASSWORD) throw new CatalogueError(`The temporary password must be at least ${MIN_PASSWORD} characters`);

  const { role, doctor_id } = checkRole(raw);
  assertCanGrant(actor, role);
  if (doctor_id) await requireDoctor(clinicId, doctor_id);

  const { data, error } = await db().auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) {
    const exists = /already|registered|exists/i.test(error?.message ?? '');
    throw new CatalogueError(exists
      ? 'An account with this email already exists. Use a different email, or reset its password in Supabase.'
      : 'Could not create the account');
  }

  const { error: linkError } = await db()
    .from('staff_members')
    .insert({ user_id: data.user.id, clinic_id: clinicId, role, doctor_id });
  if (linkError) {
    // Do not leave a login that has no clinic role behind.
    await db().auth.admin.deleteUser(data.user.id);
    throw linkError;
  }
  return { user_id: data.user.id, email, role, doctor_id };
}

async function targetRow(clinicId: string, userId: string) {
  const { data, error } = await db()
    .from('staff_members')
    .select('user_id, role')
    .eq('clinic_id', clinicId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new CatalogueError('That person is not on this clinic\'s staff list');
  return data as { user_id: string; role: StaffRole };
}

export async function updateStaff(clinicId: string, actor: Actor, userId: string, raw: Record<string, unknown>) {
  const target = await targetRow(clinicId, userId);
  if (target.role === 'owner' && actor.role !== 'owner') throw new CatalogueError('Only an owner can change an owner');

  if (raw.role !== undefined) {
    const { role, doctor_id } = checkRole(raw);
    assertCanGrant(actor, role);
    if (doctor_id) await requireDoctor(clinicId, doctor_id);
    const losesManager = MANAGER_ROLES.includes(target.role) && !MANAGER_ROLES.includes(role);
    if (losesManager) {
      if (userId === actor.userId) throw new CatalogueError('You cannot remove your own owner or admin access');
      await assertManagerRemains(clinicId, userId);
    }
    assertOk(await db()
      .from('staff_members')
      .update({ role, doctor_id })
      .eq('clinic_id', clinicId)
      .eq('user_id', userId)
      .select()
      .single());
  }

  if (typeof raw.password === 'string' && raw.password !== '') {
    if (raw.password.length < MIN_PASSWORD) throw new CatalogueError(`The new password must be at least ${MIN_PASSWORD} characters`);
    const { error } = await db().auth.admin.updateUserById(userId, { password: raw.password });
    if (error) throw new CatalogueError('Could not change the password');
  }
  return { ok: true };
}

export async function removeStaff(clinicId: string, actor: Actor, userId: string) {
  const target = await targetRow(clinicId, userId);
  if (target.role === 'owner' && actor.role !== 'owner') throw new CatalogueError('Only an owner can remove an owner');
  if (userId === actor.userId) throw new CatalogueError('You cannot remove your own access');
  if (MANAGER_ROLES.includes(target.role)) await assertManagerRemains(clinicId, userId);
  const { error } = await db().from('staff_members').delete().eq('clinic_id', clinicId).eq('user_id', userId);
  if (error) throw error;
  return { ok: true };
}
