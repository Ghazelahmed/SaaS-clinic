import 'server-only';
import { db } from './supabase';
import { CatalogueError } from './catalogue-admin';
import { logAudit } from './audit';
import { addDays, todayIn, zonedToUtc } from './time';
import { cashDifference } from './expense-rules';

/** Cash this person took today, so they can count the drawer and close it. */
export async function cashDrawer(clinic: { id: string; timezone: string }, userId: string) {
  const day = todayIn(clinic.timezone);
  const start = zonedToUtc(day, '00:00', clinic.timezone).toISOString();
  const end = zonedToUtc(addDays(day, 1), '00:00', clinic.timezone).toISOString();

  const [{ data: payments, error }, { data: closes, error: closeError }, { data: clinicRow }] = await Promise.all([
    db().from('payments').select('id, amount_cents, method, paid_at')
      .eq('clinic_id', clinic.id).eq('recorded_by', userId).gte('paid_at', start).lt('paid_at', end).order('paid_at'),
    db().from('cash_closes').select('id, expected_cents, counted_cents, note, created_at')
      .eq('clinic_id', clinic.id).eq('closed_on', day).eq('cashier_id', userId).order('created_at'),
    db().from('clinics').select('currency').eq('id', clinic.id).single(),
  ]);
  if (error) throw error;
  if (closeError) throw closeError;

  const byMethod: Record<string, number> = {};
  for (const p of payments ?? []) byMethod[p.method] = (byMethod[p.method] ?? 0) + p.amount_cents;
  return {
    day,
    currency: (clinicRow?.currency as string | undefined) ?? 'DZD',
    expected_cents: byMethod.cash ?? 0,
    by_method: byMethod,
    payments: payments ?? [],
    closes: (closes ?? []).map((c) => ({ ...c, difference_cents: cashDifference(c.expected_cents, c.counted_cents) })),
  };
}

/** Records the count of this person's cash drawer. Expected cash is worked out on the server, never trusted from the browser. */
export async function closeCash(clinic: { id: string; timezone: string }, userId: string, raw: Record<string, unknown>) {
  const counted = Number(raw.counted);
  if (!Number.isFinite(counted) || counted < 0 || counted > 10_000_000) throw new CatalogueError('Enter the amount counted in the drawer');
  const drawer = await cashDrawer(clinic, userId);
  const countedCents = Math.round(counted * 100);
  const note = typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, 200) : null;

  const { data: staff } = await db().from('staff_members').select('full_name').eq('clinic_id', clinic.id).eq('user_id', userId).maybeSingle();
  const { data, error } = await db()
    .from('cash_closes')
    .insert({
      clinic_id: clinic.id, closed_on: drawer.day, cashier_id: userId, cashier_name: staff?.full_name ?? null,
      expected_cents: drawer.expected_cents, counted_cents: countedCents, note,
    })
    .select('id, expected_cents, counted_cents, note, created_at')
    .single();
  if (error) throw error;
  const diff = cashDifference(drawer.expected_cents, countedCents);
  await logAudit(clinic.id, userId, 'cash.close', `closed drawer: counted ${(countedCents / 100).toFixed(2)}, expected ${(drawer.expected_cents / 100).toFixed(2)}`);
  return { ...data, difference_cents: diff };
}
