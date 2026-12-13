import 'server-only';
import { NextResponse } from 'next/server';
import { db, getClinicBySlug } from './supabase';
import { handleError, noStore } from './http';

export type StaffRole = 'owner' | 'admin' | 'receptionist' | 'doctor';

export const ALL_STAFF: StaffRole[] = ['owner', 'admin', 'receptionist', 'doctor'];
export const MANAGERS: StaffRole[] = ['owner', 'admin'];
export const RECEPTION: StaffRole[] = ['owner', 'admin', 'receptionist'];

function bearer(req: Request): string | null {
  const header = req.headers.get('authorization') ?? '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

/** Asks Supabase Auth which user the access token belongs to. Returns the user id, or null. */
async function userIdFromToken(token: string): Promise<string | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new Error('Supabase env vars are missing');
  const res = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anon, Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const user = await res.json().catch(() => null);
  return typeof user?.id === 'string' ? user.id : null;
}

/** The clinic slug comes from ?clinic= on GET, or from the JSON body on writes. */
async function clinicSlugFrom(req: Request): Promise<string> {
  const fromQuery = new URL(req.url).searchParams.get('clinic');
  if (fromQuery) return fromQuery;
  // clone() so the route can still read the body afterwards.
  const body = await req.clone().json().catch(() => null);
  return body && typeof body.clinic === 'string' ? body.clinic : '';
}

/**
 * Staff gate. Returns null when the caller is signed in and holds one of `roles`
 * at the clinic named in the request. Otherwise returns a 401/403/404 response.
 * The service-role client bypasses RLS, so this check is the tenant boundary.
 */
export async function requireStaff(req: Request, roles: StaffRole[] = ALL_STAFF): Promise<NextResponse | null> {
  try {
    const token = bearer(req);
    let userId: string | null = null;
    try {
      userId = token ? await userIdFromToken(token) : null;
    } catch {
      // Supabase Auth could not be reached. Refuse rather than guess.
      return NextResponse.json({ error: 'auth_unavailable' }, { status: 503, headers: noStore });
    }
    if (!userId) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: noStore });
    }

    const slug = await clinicSlugFrom(req);
    const clinic = slug ? await getClinicBySlug(slug) : null;
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });

    const { data, error } = await db()
      .from('staff_members')
      .select('role')
      .eq('user_id', userId)
      .eq('clinic_id', clinic.id)
      .maybeSingle();
    if (error) throw error;

    if (!data || !roles.includes(data.role as StaffRole)) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: noStore });
    }
    return null;
  } catch (e) {
    return handleError(e);
  }
}

/** The caller's user id and role at this clinic, or null. Call after requireStaff has passed. */
export async function callerAt(req: Request, clinicId: string): Promise<{ userId: string; role: StaffRole } | null> {
  const token = bearer(req);
  const userId = token ? await userIdFromToken(token) : null;
  if (!userId) return null;
  const { data, error } = await db()
    .from('staff_members')
    .select('role')
    .eq('user_id', userId)
    .eq('clinic_id', clinicId)
    .maybeSingle();
  if (error) throw error;
  return data ? { userId, role: data.role as StaffRole } : null;
}

/**
 * The scope of a signed-in staff member at this clinic. Doctors are restricted to their own doctor record.
 * Call after requireStaff has passed. Returns null if the caller is not staff at the clinic.
 */
export async function staffScope(req: Request, clinicId: string): Promise<{ restricted: boolean; doctorId: string | null } | null> {
  const token = bearer(req);
  const userId = token ? await userIdFromToken(token) : null;
  if (!userId) return null;
  const { data, error } = await db()
    .from('staff_members')
    .select('role, doctor_id')
    .eq('user_id', userId)
    .eq('clinic_id', clinicId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  // A doctor with no doctor_id would be unrestricted if we returned null here, so they are restricted to nothing.
  if (data.role === 'doctor') return { restricted: true, doctorId: data.doctor_id ?? null };
  return { restricted: false, doctorId: null };
}
