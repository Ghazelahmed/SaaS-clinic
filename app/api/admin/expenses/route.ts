import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, callerAt, MANAGERS } from '@/lib/auth';
import { CatalogueError } from '@/lib/catalogue-admin';
import { addExpense, listExpenses, removeExpense } from '@/lib/expenses';
import { isValidDateString, todayIn } from '@/lib/time';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** Expenses for a date range. Owners and admins only. */
export async function GET(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const sp = new URL(req.url).searchParams;
    const clinic = await getClinicBySlug(sp.get('clinic') ?? '');
    if (!clinic) return json({ error: 'not_found' }, 404);
    const to = sp.get('to') ?? todayIn(clinic.timezone);
    const from = sp.get('from') ?? `${to.slice(0, 8)}01`;
    if (!isValidDateString(from) || !isValidDateString(to) || from > to) return json({ error: 'invalid', message: 'Choose a valid range' }, 400);
    return json(await listExpenses(clinic.id, from, to));
  } catch (e) {
    return handleError(e);
  }
}

/** Adds an expense. Owners and admins only. */
export async function POST(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b || typeof b !== 'object') return json({ error: 'invalid', message: 'Missing body' }, 400);
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return json({ error: 'not_found' }, 404);
    const actor = await callerAt(req, clinic.id);
    if (!actor) return json({ error: 'forbidden' }, 403);
    return json({ expense: await addExpense(clinic.id, actor.userId, b) }, 201);
  } catch (e) {
    if (e instanceof CatalogueError) return json({ error: 'invalid', message: e.message }, 400);
    return handleError(e);
  }
}

/** Removes an expense. Owners and admins only. */
export async function DELETE(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const b = await req.json().catch(() => null);
    if (!b || typeof b.id !== 'string') return json({ error: 'invalid', message: 'Missing id' }, 400);
    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return json({ error: 'not_found' }, 404);
    const actor = await callerAt(req, clinic.id);
    if (!actor) return json({ error: 'forbidden' }, 403);
    return json(await removeExpense(clinic.id, actor.userId, b.id));
  } catch (e) {
    return handleError(e);
  }
}
