import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { db, getClinicBySlug } from './supabase';
import { CatalogueError } from './catalogue-admin';

const SLUG = /^[a-z0-9-]{3,60}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function tokenMatches(given: string, expected: string) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function validTimezone(tz: string) {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}

/** True when this clinic already has an owner, so the setup page should close. */
export async function setupClosed(slug: string): Promise<boolean> {
  const clinic = await getClinicBySlug(slug);
  if (!clinic) return false;
  const { count, error } = await db()
    .from('staff_members').select('id', { count: 'exact', head: true })
    .eq('clinic_id', clinic.id).eq('role', 'owner');
  if (error) throw error;
  return (count ?? 0) > 0;
}

/**
 * Creates the clinic (if it does not exist yet) and its first owner login.
 * Needs SETUP_TOKEN from the server environment, so strangers cannot claim a public deployment.
 */
export async function runSetup(raw: Record<string, unknown>) {
  const expected = process.env.SETUP_TOKEN ?? '';
  if (expected.length < 16) throw new CatalogueError('Setup is not enabled. Add SETUP_TOKEN (16 characters or more) in the hosting settings first.');
  const token = typeof raw.token === 'string' ? raw.token : '';
  if (!tokenMatches(token, expected)) throw new CatalogueError('The setup code is wrong');

  const slug = typeof raw.slug === 'string' ? raw.slug.trim().toLowerCase() : '';
  if (!SLUG.test(slug)) throw new CatalogueError('The web address name must be 3 to 60 letters, digits or dashes');
  const name = typeof raw.clinic_name === 'string' ? raw.clinic_name.trim() : '';
  if (name.length < 2 || name.length > 120) throw new CatalogueError('Enter the clinic name');
  const timezone = typeof raw.timezone === 'string' && raw.timezone.trim() ? raw.timezone.trim() : 'Africa/Algiers';
  if (!validTimezone(timezone)) throw new CatalogueError('Unknown timezone, for example Africa/Algiers or Europe/Paris');
  const fullName = typeof raw.full_name === 'string' ? raw.full_name.trim() : '';
  if (fullName.length < 2) throw new CatalogueError('Enter your name');
  const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email)) throw new CatalogueError('Enter a valid email address');
  const password = typeof raw.password === 'string' ? raw.password : '';
  if (password.length < 10) throw new CatalogueError('The password must be at least 10 characters');

  if (await setupClosed(slug)) throw new CatalogueError('Setup is already complete for this clinic. Sign in at the admin page.');

  let clinic = await getClinicBySlug(slug);
  if (!clinic) {
    const { data, error } = await db().from('clinics').insert({ slug, name, timezone }).select('id').single();
    if (error) throw error;
    clinic = { id: data.id } as NonNullable<typeof clinic>;
  }

  const { data: created, error: userError } = await db().auth.admin.createUser({ email, password, email_confirm: true });
  if (userError || !created.user) {
    throw new CatalogueError(/already|registered|exists/i.test(userError?.message ?? '')
      ? 'An account with this email already exists'
      : 'Could not create the owner login');
  }
  const { error: linkError } = await db()
    .from('staff_members')
    .insert({ user_id: created.user.id, clinic_id: clinic.id, role: 'owner', full_name: fullName });
  if (linkError) {
    await db().auth.admin.deleteUser(created.user.id);
    throw linkError;
  }
  return { slug, email };
}
