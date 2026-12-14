import 'server-only';
import { db } from './supabase';
import { CatalogueError } from './catalogue-admin';
import { checkExpense } from './expense-rules';
import { logAudit } from './audit';

/** Expenses in a date range (inclusive), with totals by category. */
export async function listExpenses(clinicId: string, from: string, to: string) {
  const { data, error } = await db()
    .from('expenses')
    .select('id, expense_date, category, amount_cents, note')
    .eq('clinic_id', clinicId).gte('expense_date', from).lte('expense_date', to)
    .order('expense_date', { ascending: false });
  if (error) throw error;
  const items = data ?? [];
  const byCategory: Record<string, number> = {};
  for (const e of items) byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount_cents;
  return { items, total_cents: items.reduce((sum, e) => sum + e.amount_cents, 0), by_category: byCategory };
}

export async function addExpense(clinicId: string, userId: string, raw: Record<string, unknown>) {
  const v = checkExpense(raw);
  if (!v.ok) throw new CatalogueError(v.error);
  const { data, error } = await db()
    .from('expenses').insert({ ...v.value, clinic_id: clinicId, created_by: userId })
    .select('id, expense_date, category, amount_cents, note').single();
  if (error) throw error;
  await logAudit(clinicId, userId, 'expense.add', `added expense ${(v.value.amount_cents / 100).toFixed(2)} (${v.value.category})`);
  return data;
}

export async function removeExpense(clinicId: string, userId: string, id: string) {
  const { error } = await db().from('expenses').delete().eq('id', id).eq('clinic_id', clinicId);
  if (error) throw error;
  await logAudit(clinicId, userId, 'expense.remove', 'removed an expense');
  return { ok: true };
}
