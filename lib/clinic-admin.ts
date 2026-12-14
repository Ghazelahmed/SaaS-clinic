import 'server-only';
import { db } from './supabase';
import { CatalogueError } from './catalogue-admin';
import type { StaffRole } from './auth';
import { normalizePhone } from './phone';
import { isCurrency } from './currency';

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
  return assertOk(await db().from('clinics').select('name, logo_url, phone, currency').eq('id', clinicId).single());
}

export async function saveProfile(clinicId: string, raw: Record<string, unknown>) {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name.length < 2 || name.length > 120) throw new CatalogueError('Clinic name must be 2 to 120 characters');

  const logo = typeof raw.logo_url === 'string' ? raw.logo_url.trim() : '';
  if (logo && !/^https:\/\/\S+$/.test(logo)) throw new CatalogueError('The logo must be an https:// web address, or left empty');

  const rawPhone = typeof raw.phone === 'string' ? raw.phone.trim() : '';
  const phone = rawPhone ? normalizePhone(rawPhone) : null;
  if (rawPhone && !phone) throw new CatalogueError('Enter a valid phone number, for example +213 555 123 456 or 0555 12 34 56');

  const currency = raw.currency === undefined ? null : String(raw.currency).trim().toUpperCase();
  if (currency !== null && !isCurrency(currency)) throw new CatalogueError('Choose a currency from the list');

  const patch: Record<string, unknown> = { name, logo_url: logo || null, phone };
  if (currency) patch.currency = currency;
  const saved = assertOk(await db()
    .from('clinics')
    .update(patch)
    .eq('id', clinicId)
    .select('name, logo_url, phone, currency')
    .single());

  // One unit for the whole clinic: every service takes the clinic's currency.
  if (currency) {
    const { error } = await db().from('services').update({ currency }).eq('clinic_id', clinicId);
    if (error) throw error;
  }
  return saved;
}

/* ---------- Staff ---------- */

function checkRole(raw: Record<string, unknown>) {
  const role = raw.role;
  if (typeof role !== 'string' || !ROLES.includes(role as StaffRole)) throw new CatalogueError('Choose a valid role');
  const doctorId = role === 'doctor' && typeof raw.doctor_id === 'string' ? raw.doctor_id : null;
  if (role === 'doctor' && !doctorId) throw new CatalogueError('A doctor must be linked to a doctor record');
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

/** The clinic must keep at least one owner or admin with a login, so nobody is locked out. */
async function assertManagerRemains(clinicId: string, exceptRowId: string) {
  const { count, error } = await db()
    .from('staff_members')
    .select('id', { count: 'exact', head: true })
    .eq('clinic_id', clinicId)
    .in('role', MANAGER_ROLES)
    .not('user_id', 'is', null)
    .neq('id', exceptRowId);
  if (error) throw error;
  if (!count) throw new CatalogueError('The clinic needs at least one owner or admin with a login');
}

export async function listStaff(clinicId: string) {
  const rows = assertOk(await db()
    .from('staff_members')
    .select('id, user_id, role, doctor_id, full_name')
    .eq('clinic_id', clinicId));
  const staff = await Promise.all((rows ?? []).map(async (r) => {
    let email: string | null = null;
    if (r.user_id) {
      const { data } = await db().auth.admin.getUserById(r.user_id);
      email = data.user?.email ?? null;
    }
    return {
      id: r.id as string,
      has_login: !!r.user_id,
      email,
      full_name: (r.full_name as string | null) ?? null,
      role: r.role as string,
      doctor_id: r.doctor_id as string | null,
    };
  }));
  return staff.sort((a, b) => (a.full_name ?? a.email ?? '').localeCompare(b.full_name ?? b.email ?? ''));
}

/**
 * Adds a person to the clinic. Name is required. Email and password are optional:
 * without them the person is only listed, and a login can be given later with assignLogin.
 */
export async function createStaff(clinicId: string, actor: Actor, raw: Record<string, unknown>) {
  const fullName = typeof raw.full_name === 'string' ? raw.full_name.trim() : '';
  if (fullName.length < 2 || fullName.length > 120) throw new CatalogueError('Enter the person\'s name (2 to 120 characters)');
  const { role, doctor_id } = checkRole(raw);
  assertCanGrant(actor, role);
  if (doctor_id) await requireDoctor(clinicId, doctor_id);

  const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
  if (!email) {
    const { data, error } = await db()
      .from('staff_members')
      .insert({ clinic_id: clinicId, role, doctor_id, full_name: fullName, user_id: null })
      .select('id')
      .single();
    if (error) throw error;
    return { id: data.id, full_name: fullName, has_login: false, role, doctor_id };
  }
  return assignLogin(clinicId, actor, { full_name: fullName, role, doctor_id, email, password: raw.password });
}

/** Creates a login for a person and links it to the clinic. Used for new logins and for people added by name first. */
export async function assignLogin(clinicId: string, actor: Actor, raw: Record<string, unknown>) {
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
      : 'Could not create the login');
  }
  const fullName = typeof raw.full_name === 'string' && raw.full_name.trim() ? raw.full_name.trim() : null;

  if (typeof raw.row_id === 'string') {
    // Give a login to a person already on the list.
    const { error: updateError } = await db()
      .from('staff_members')
      .update({ user_id: data.user.id, role, doctor_id })
      .eq('id', raw.row_id).eq('clinic_id', clinicId).is('user_id', null);
    if (updateError) { await db().auth.admin.deleteUser(data.user.id); throw updateError; }
    return { id: raw.row_id, email, has_login: true, role, doctor_id };
  }

  const { data: row, error: linkError } = await db()
    .from('staff_members')
    .insert({ user_id: data.user.id, clinic_id: clinicId, role, doctor_id, full_name: fullName })
    .select('id')
    .single();
  if (linkError) {
    // Do not leave a login with no clinic role behind.
    await db().auth.admin.deleteUser(data.user.id);
    throw linkError;
  }
  return { id: row.id, email, full_name: fullName, has_login: true, role, doctor_id };
}

async function targetRow(clinicId: string, rowId: string) {
  const { data, error } = await db()
    .from('staff_members')
    .select('id, user_id, role')
    .eq('clinic_id', clinicId)
    .eq('id', rowId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new CatalogueError('That person is not on this clinic\'s staff list');
  return data as { id: string; user_id: string | null; role: StaffRole };
}

export async function updateStaff(clinicId: string, actor: Actor, rowId: string, raw: Record<string, unknown>) {
  const target = await targetRow(clinicId, rowId);
  if (target.role === 'owner' && actor.role !== 'owner') throw new CatalogueError('Only an owner can change an owner');

  if (raw.role !== undefined) {
    const { role, doctor_id } = checkRole(raw);
    assertCanGrant(actor, role);
    if (doctor_id) await requireDoctor(clinicId, doctor_id);
    const losesManager = MANAGER_ROLES.includes(target.role) && !MANAGER_ROLES.includes(role);
    if (losesManager) {
      if (target.user_id === actor.userId) throw new CatalogueError('You cannot remove your own owner or admin access');
      await assertManagerRemains(clinicId, rowId);
    }
    assertOk(await db()
      .from('staff_members')
      .update({ role, doctor_id })
      .eq('clinic_id', clinicId)
      .eq('id', rowId)
      .select()
      .single());
  }

  if (typeof raw.full_name === 'string' && raw.full_name.trim()) {
    assertOk(await db().from('staff_members').update({ full_name: raw.full_name.trim().slice(0, 120) }).eq('id', rowId).select().single());
  }

  if (typeof raw.password === 'string' && raw.password !== '') {
    if (!target.user_id) throw new CatalogueError('This person has no login yet. Give them one first.');
    if (raw.password.length < MIN_PASSWORD) throw new CatalogueError(`The new password must be at least ${MIN_PASSWORD} characters`);
    const { error } = await db().auth.admin.updateUserById(target.user_id, { password: raw.password });
    if (error) throw new CatalogueError('Could not change the password');
  }
  return { ok: true };
}

export async function removeStaff(clinicId: string, actor: Actor, rowId: string) {
  const target = await targetRow(clinicId, rowId);
  if (target.role === 'owner' && actor.role !== 'owner') throw new CatalogueError('Only an owner can remove an owner');
  if (target.user_id && target.user_id === actor.userId) throw new CatalogueError('You cannot remove your own access');
  if (MANAGER_ROLES.includes(target.role)) await assertManagerRemains(clinicId, rowId);
  const { error } = await db().from('staff_members').delete().eq('clinic_id', clinicId).eq('id', rowId);
  if (error) throw error;
  return { ok: true };
}
