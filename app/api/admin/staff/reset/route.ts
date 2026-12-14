import { NextResponse } from 'next/server';
import { getClinicBySlug, db } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, callerAt, MANAGERS } from '@/lib/auth';
import { logAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/**
 * Emails a password-reset link to a staff member who has a login. The link opens /staff/reset on this site.
 * Owners and admins only. The email is sent by the sign-in service, which may limit how many it sends per hour.
 */
export async function POST(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b || typeof b.id !== 'string') return json({ error: 'invalid', message: 'Missing id' }, 400);
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return json({ error: 'not_found' }, 404);
    const actor = await callerAt(req, clinic.id);
    if (!actor) return json({ error: 'forbidden' }, 403);

    const { data: row } = await db().from('staff_members').select('user_id, full_name').eq('id', b.id).eq('clinic_id', clinic.id).maybeSingle();
    if (!row?.user_id) return json({ error: 'invalid', message: 'This person has no login yet' }, 400);
    const { data: userData, error: userError } = await db().auth.admin.getUserById(row.user_id);
    if (userError || !userData.user?.email) return json({ error: 'invalid', message: 'No email is set for this login' }, 400);

    const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!base || !anon) return json({ error: 'not_configured', message: 'Sign-in is not configured' }, 503);
    const redirect = `${new URL(req.url).origin}/staff/reset`;
    const r = await fetch(`${base}/auth/v1/recover?redirect_to=${encodeURIComponent(redirect)}`, {
      method: 'POST',
      headers: { apikey: anon, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: userData.user.email }),
    });
    if (!r.ok) return json({ error: 'send_failed', message: 'The reset email could not be sent. Try again in a few minutes.' }, 502);

    await logAudit(clinic.id, actor.userId, 'staff.reset', `sent a password reset email to ${row.full_name ?? 'a staff member'}`);
    return json({ ok: true, email: userData.user.email });
  } catch (e) {
    return handleError(e);
  }
}
