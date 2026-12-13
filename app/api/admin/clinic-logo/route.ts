import { NextResponse } from 'next/server';
import { db, getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, callerAt, MANAGERS } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const BUCKET = 'clinic-logos';
const MAX_BYTES = 2 * 1024 * 1024;
const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** Uploads a PNG, JPG or WebP logo (max 2 MB) and sets it as the clinic logo. Owners and admins only. */
export async function POST(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const form = await req.formData();
    const clinic = await getClinicBySlug(String(form.get('clinic') ?? ''));
    if (!clinic) return json({ error: 'not_found' }, 404);
    if (!(await callerAt(req, clinic.id))) return json({ error: 'forbidden' }, 403);

    const file = form.get('file');
    if (!(file instanceof File)) return json({ error: 'invalid', message: 'Choose an image file' }, 400);
    const ext = TYPES[file.type];
    if (!ext) return json({ error: 'invalid', message: 'Use a PNG, JPG or WebP image' }, 400);
    if (file.size > MAX_BYTES) return json({ error: 'invalid', message: 'The logo must be 2 MB or smaller' }, 400);

    const path = `${clinic.id}/logo-${Date.now()}.${ext}`;
    const { error } = await db().storage.from(BUCKET).upload(path, new Uint8Array(await file.arrayBuffer()), {
      contentType: file.type,
      upsert: false,
    });
    if (error) {
      return json({ error: 'storage', message: 'Could not store the logo. Run supabase/setup_storage.sql in Supabase first.' }, 500);
    }
    const { data } = db().storage.from(BUCKET).getPublicUrl(path);
    const { error: updateError } = await db().from('clinics').update({ logo_url: data.publicUrl }).eq('id', clinic.id);
    if (updateError) throw updateError;
    return json({ logo_url: data.publicUrl }, 201);
  } catch (e) {
    return handleError(e);
  }
}
