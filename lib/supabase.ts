import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cached: SupabaseClient | null = null;

/**
 * Service-role client. Bypasses RLS, so use it only in server routes,
 * and enforce tenant scoping (clinic_id) in every query yourself.
 */
export function db(): SupabaseClient {
  if (cached) return cached;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase env vars are missing');
  cached = createClient(url, key, { auth: { persistSession: false } });
  return cached;
}

export async function getClinicBySlug(slug: string) {
  const { data, error } = await db()
    .from('clinics')
    .select('id, slug, name, timezone, phone, logo_url, settings')
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw error;
  return data;
}
