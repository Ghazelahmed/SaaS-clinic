import { NextResponse } from 'next/server';
import { getClinicBySlug, db } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, MANAGERS } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** The latest changes made in the admin: who did what and when. Owners and admins only. */
export async function GET(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const clinic = await getClinicBySlug(new URL(req.url).searchParams.get('clinic') ?? '');
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    const { data, error } = await db()
      .from('audit_log').select('id, actor_name, action, summary, created_at')
      .eq('clinic_id', clinic.id).order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    return NextResponse.json({ entries: data ?? [] }, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
