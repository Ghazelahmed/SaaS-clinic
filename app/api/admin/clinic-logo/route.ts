import { NextResponse } from 'next/server';
import { db, getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, callerAt, MANAGERS } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const BUCKET = 'clinic-logos';
const MAX_BYTES = 2 * 1024 * 1024;
const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** Creates the public logo bucket. Only called when an upload reports that the bucket is missing. No SQL is required. */
async function createBucketIfMissing() {
  const { error } = await db().storage.createBucket(BUCKET, { public: true });
  if (error && !/already exists|duplicate/i.test(error.message)) throw error;
}

/** Uploads the file; if the bucket does not exist yet, creates it once and tries again. Returns the storage error text, if any. */
async function storeFile(path: string, bytes: Uint8Array, contentType: string): Promise<string | null> {
  const attempt = () => db().storage.from(BUCKET).upload(path, bytes, { contentType, upsert: false });
  let { error } = await attempt();
  if (error && /bucket|not found/i.test(error.message)) {
    await createBucketIfMissing();
    ({ error } = await attempt());
  }
  return error ? error.message : null;
}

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
    const storageError = await storeFile(path, new Uint8Array(await file.arrayBuffer()), file.type);
    if (storageError) return json({ error: 'storage', message: `Could not store the logo: ${storageError}` }, 500);

    const { data } = db().storage.from(BUCKET).getPublicUrl(path);
    const { error: updateError } = await db().from('clinics').update({ logo_url: data.publicUrl }).eq('id', clinic.id);
    if (updateError) throw updateError;
    return json({ logo_url: data.publicUrl }, 201);
  } catch (e) {
    return handleError(e);
  }
}
