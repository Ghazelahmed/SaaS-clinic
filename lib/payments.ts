import 'server-only';
import { db } from './supabase';
import { CatalogueError } from './catalogue-admin';

const METHODS = ['cash', 'card', 'transfer', 'cheque', 'other'] as const;

/** Records a payment against one visit. Amounts are in the clinic's currency units, stored as cents. */
export async function recordPayment(clinicId: string, userId: string, raw: Record<string, unknown>) {
  const appointmentId = typeof raw.appointment_id === 'string' ? raw.appointment_id : '';
  if (!appointmentId) throw new CatalogueError('Missing visit');
  const amount = Number(raw.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) throw new CatalogueError('Enter an amount greater than 0');
  const method = (METHODS as readonly string[]).includes(String(raw.method)) ? String(raw.method) : 'cash';
  const note = typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, 200) : null;

  const { data: visit } = await db()
    .from('appointments').select('id').eq('id', appointmentId).eq('clinic_id', clinicId).maybeSingle();
  if (!visit) throw new CatalogueError('That visit does not belong to this clinic');

  const { data, error } = await db()
    .from('payments')
    .insert({ clinic_id: clinicId, appointment_id: appointmentId, amount_cents: Math.round(amount * 100), method, note, recorded_by: userId })
    .select('id, appointment_id, amount_cents, method, paid_at')
    .single();
  if (error) throw error;
  return data;
}
