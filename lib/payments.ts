import 'server-only';
import { db } from './supabase';
import { CatalogueError } from './catalogue-admin';
import { logAudit } from './audit';
import { owedCents } from './payment-rules';

const METHODS = ['cash', 'card', 'transfer', 'cheque', 'other'] as const;
const MAX_CENTS = 1_000_000_000;

/**
 * Records a payment or a refund against one visit. Amounts are in the clinic's currency units, stored as cents.
 * A refund is stored as a negative payment row, so totals and cash figures net out without deleting anything.
 * Refunds are limited to owners and admins and cannot exceed what the visit has been paid so far.
 */
export async function recordPayment(
  clinicId: string,
  userId: string,
  raw: Record<string, unknown>,
  opts: { refund?: boolean; canRefund?: boolean } = {},
) {
  const appointmentId = typeof raw.appointment_id === 'string' ? raw.appointment_id : '';
  if (!appointmentId) throw new CatalogueError('Missing visit');
  const amount = Number(raw.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) throw new CatalogueError('Enter an amount greater than 0');
  const cents = Math.round(amount * 100);
  const method = (METHODS as readonly string[]).includes(String(raw.method)) ? String(raw.method) : 'cash';
  const note = typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, 200) : null;
  if (opts.refund && !note) throw new CatalogueError('Write a reason for the refund');
  if (opts.refund && !opts.canRefund) throw new CatalogueError('Only owners and admins can give refunds');

  const { data: visit } = await db()
    .from('appointments').select('id, service_id, discount_cents').eq('id', appointmentId).eq('clinic_id', clinicId).maybeSingle();
  if (!visit) throw new CatalogueError('That visit does not belong to this clinic');

  const { data: rows, error: sumErr } = await db()
    .from('payments').select('amount_cents').eq('appointment_id', appointmentId).eq('clinic_id', clinicId);
  if (sumErr) throw sumErr;
  const paid = (rows ?? []).reduce((sum, r) => sum + r.amount_cents, 0);

  if (opts.refund) {
    if (cents > paid) throw new CatalogueError('The refund is more than the visit has been paid');
  } else {
    if (cents > MAX_CENTS) throw new CatalogueError('Amount is too large');
    const { data: svc } = await db().from('services').select('price_cents').eq('id', visit.service_id).maybeSingle();
    const owed = owedCents(svc?.price_cents ?? 0, visit.discount_cents ?? 0, paid);
    if (owed <= 0) throw new CatalogueError('This visit is already fully paid');
    if (cents > owed) throw new CatalogueError('The payment is more than what is still owed');
  }

  const { data, error } = await db()
    .from('payments')
    .insert({
      clinic_id: clinicId, appointment_id: appointmentId,
      amount_cents: opts.refund ? -cents : cents, method, note, recorded_by: userId,
    })
    .select('id, appointment_id, amount_cents, method, paid_at')
    .single();
  if (error) throw error;
  const label = opts.refund ? 'payment.refund' : 'payment.add';
  await logAudit(clinicId, userId, label, `${opts.refund ? 'refunded' : 'recorded'} ${(cents / 100).toFixed(2)} by ${method}`);
  return data;
}

/** Sets the discount on one visit. Owners and admins only. The discount cannot exceed the service price. */
export async function setDiscount(clinicId: string, userId: string, raw: Record<string, unknown>) {
  const appointmentId = typeof raw.appointment_id === 'string' ? raw.appointment_id : '';
  if (!appointmentId) throw new CatalogueError('Missing visit');
  const amount = Number(raw.amount);
  if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) throw new CatalogueError('Enter a discount of 0 or more');
  const cents = Math.round(amount * 100);

  const { data: visit } = await db()
    .from('appointments').select('id, service_id').eq('id', appointmentId).eq('clinic_id', clinicId).maybeSingle();
  if (!visit) throw new CatalogueError('That visit does not belong to this clinic');
  const { data: svc } = await db().from('services').select('price_cents').eq('id', visit.service_id).maybeSingle();
  if (cents > (svc?.price_cents ?? 0)) throw new CatalogueError('The discount cannot be more than the price');

  const { error } = await db().from('appointments').update({ discount_cents: cents }).eq('id', appointmentId).eq('clinic_id', clinicId);
  if (error) throw error;
  await logAudit(clinicId, userId, 'visit.discount', `set discount to ${(cents / 100).toFixed(2)}`);
  return { appointment_id: appointmentId, discount_cents: cents };
}
