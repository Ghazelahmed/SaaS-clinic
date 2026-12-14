import 'server-only';
import { db } from './supabase';

/**
 * Writes one line to the activity log. Best effort: a logging failure is reported in the server log
 * but never blocks the change itself.
 */
export async function logAudit(clinicId: string, userId: string | null, action: string, summary: string): Promise<void> {
  try {
    let actorName: string | null = null;
    if (userId) {
      const { data } = await db()
        .from('staff_members').select('full_name').eq('clinic_id', clinicId).eq('user_id', userId).maybeSingle();
      actorName = data?.full_name ?? null;
    }
    const { error } = await db().from('audit_log').insert({
      clinic_id: clinicId, actor_id: userId, actor_name: actorName, action: action.slice(0, 60), summary: summary.slice(0, 300),
    });
    if (error) console.error('[audit] insert failed', error.message);
  } catch (e) {
    console.error('[audit]', e);
  }
}
