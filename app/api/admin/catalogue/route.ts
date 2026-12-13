import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, MANAGERS } from '@/lib/auth';
import { CatalogueError, listCatalogue, saveDoctor, saveService } from '@/lib/catalogue-admin';

export const dynamic = 'force-dynamic';

const bad = (message: string) => NextResponse.json({ error: 'invalid', message }, { status: 400, headers: noStore });

/** Doctors, services and departments for the admin catalogue screen. Owners and admins only. */
export async function GET(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const clinic = await getClinicBySlug(new URL(req.url).searchParams.get('clinic') ?? '');
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    return NextResponse.json(await listCatalogue(clinic.id), { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}

/** Create (no id) or update (with id) a doctor or service. */
export async function POST(req: Request) {
  return save(req, false);
}

export async function PATCH(req: Request) {
  return save(req, true);
}

async function save(req: Request, isUpdate: boolean) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b || typeof b.values !== 'object' || b.values === null) return bad('Missing values');
    if (isUpdate && typeof b.id !== 'string') return bad('Missing id');
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });

    const id = isUpdate ? String(b.id) : null;
    const row =
      b.kind === 'doctor' ? await saveDoctor(clinic.id, id, b.values) :
      b.kind === 'service' ? await saveService(clinic.id, id, b.values) :
      null;
    if (!row) return bad('Unknown kind');
    return NextResponse.json({ row }, { status: isUpdate ? 200 : 201, headers: noStore });
  } catch (e) {
    if (e instanceof CatalogueError) return bad(e.message);
    return handleError(e);
  }
}
