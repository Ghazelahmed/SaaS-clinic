import { isValidDateString } from './time';

export const EXPENSE_CATEGORIES = ['rent', 'salaries', 'supplies', 'utilities', 'equipment', 'other'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export type ExpenseCheck =
  | { ok: true; value: { expense_date: string; category: ExpenseCategory; amount_cents: number; note: string | null } }
  | { ok: false; error: string };

/** Checks one expense entry. Amounts are in the clinic's currency units and stored as cents. */
export function checkExpense(raw: Record<string, unknown>): ExpenseCheck {
  const date = typeof raw.expense_date === 'string' ? raw.expense_date : '';
  if (!isValidDateString(date)) return { ok: false, error: 'Choose a valid date' };
  const category = String(raw.category ?? '');
  if (!(EXPENSE_CATEGORIES as readonly string[]).includes(category)) return { ok: false, error: 'Choose a category' };
  const amount = Number(raw.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) return { ok: false, error: 'Enter an amount greater than 0' };
  const note = typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, 200) : null;
  return {
    ok: true,
    value: { expense_date: date, category: category as ExpenseCategory, amount_cents: Math.round(amount * 100), note },
  };
}

/** Cash counted minus cash expected. Zero means the drawer matches. */
export function cashDifference(expectedCents: number, countedCents: number): number {
  return countedCents - expectedCents;
}
