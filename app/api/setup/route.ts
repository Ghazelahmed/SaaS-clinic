import { NextResponse } from 'next/server';
import { handleError, noStore } from '@/lib/http';
import { runSetup, setupClosed } from '@/lib/setup';
import { CatalogueError } from '@/lib/catalogue-admin';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** Whether setup for this clinic is already done. */
export async function GET(req: Request) {
  try {
    const slug = new URL(req.url).searchParams.get('clinic') ?? 'atlas-polyclinic';
    return json({ closed: await setupClosed(slug), setupEnabled: (process.env.SETUP_TOKEN ?? '').length >= 16 });
  } catch (e) {
    return handleError(e);
  }
}

/** Creates the clinic and its first owner. Needs the setup code. Closes once the clinic has an owner. */
export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => null);
    if (!b || typeof b !== 'object') return json({ error: 'invalid', message: 'Missing details' }, 400);
    return json(await runSetup(b), 201);
  } catch (e) {
    if (e instanceof CatalogueError) return json({ error: 'invalid', message: e.message }, 400);
    return handleError(e);
  }
}
