import 'server-only';
import { db } from './supabase';

/** Replaces the patient's phone. It has a valid E.164 shape but is not an assignable number. */
export const ANON_PHONE = '+100000000000';
export const ANON_NAME = 'Deleted patient';

export class PrivacyError extends Error {}

/**
 * Removes a patient's personal data at one clinic: name, phone and notes on visits and waitlist entries,
 * the phone in notification logs, and the phone's verification-code requests.
 * Visit records stay, so the clinic's totals and history still add up. Refused while the patient has upcoming visits.
 */
export async function anonymisePatient(clinicId: string, phone: string): Promise<{ appointments: number; waitlist: number; logs: number }> {
  const { data: upcoming, error: upErr } = await db()
    .from('appointments').select('id')
    .eq('clinic_id', clinicId).eq('patient_phone', phone).eq('status', 'scheduled')
    .gte('starts_at', new Date().toISOString()).limit(1);
  if (upErr) throw upErr;
  if (upcoming && upcoming.length > 0) {
    throw new PrivacyError('This patient has upcoming visits. Cancel them first, then delete the data.');
  }

  const { data: appts, error: aErr } = await db()
    .from('appointments')
    .update({ patient_name: ANON_NAME, patient_phone: ANON_PHONE, notes: null })
    .eq('clinic_id', clinicId).eq('patient_phone', phone).select('id');
  if (aErr) throw aErr;

  const { data: wl, error: wErr } = await db()
    .from('waitlist')
    .update({ patient_name: ANON_NAME, patient_phone: ANON_PHONE })
    .eq('clinic_id', clinicId).eq('patient_phone', phone).select('id');
  if (wErr) throw wErr;

  const { data: logs, error: lErr } = await db()
    .from('notification_logs')
    .update({ recipient: 'deleted' })
    .eq('clinic_id', clinicId).eq('recipient', phone).select('id');
  if (lErr) throw lErr;

  // Verification-code requests are not tied to a clinic, so they are removed for this phone number.
  const { error: oErr } = await db().from('otp_requests').delete().eq('phone', phone);
  if (oErr) throw oErr;

  return { appointments: appts?.length ?? 0, waitlist: wl?.length ?? 0, logs: logs?.length ?? 0 };
}
