import 'server-only';
import { db } from './supabase';
import { dispatch, WA_TEMPLATES } from './notify';
import { INTL_TAG } from './i18n/messages';
import { isLocale } from './i18n/resolve';
import { reminderDue } from './wa-window';

/** Embedded relations come back as arrays in the type, but each is a single row. */
function one<T>(v: T | T[] | null | undefined): T | undefined {
  return Array.isArray(v) ? v[0] : (v ?? undefined);
}

/** Patients are reminded once, this many hours before the visit. */
export const REMIND_HOURS = 24;

/**
 * Sends the appointment reminder to every scheduled visit starting within REMIND_HOURS
 * that has not been reminded yet. Run it hourly from a scheduler (see README "Reminders").
 * An appointment is marked reminded only when a channel delivered, so a failure is retried on the next run.
 */
export async function sendDueReminders(now = new Date()): Promise<{ sent: number; failed: number }> {
  const until = new Date(now.getTime() + REMIND_HOURS * 3600_000).toISOString();
  const { data, error } = await db()
    .from('appointments')
    .select('id, clinic_id, patient_name, patient_phone, starts_at, locale, services(name), doctors(full_name), clinics(name, timezone)')
    .eq('status', 'scheduled')
    .is('reminded_at', null)
    .gt('starts_at', now.toISOString())
    .lte('starts_at', until);
  if (error) throw error;

  let sent = 0;
  let failed = 0;
  for (const a of data ?? []) {
    const lang = isLocale(a.locale) ? a.locale : 'en';
    const service0 = one(a.services);
    const doctor0 = one(a.doctors);
    const clinic0 = one(a.clinics);
    const tz: string = clinic0?.timezone ?? 'UTC';
    // Not yet: the patient's buttons only work on the visit day, inside the reply window.
    if (!reminderDue(new Date(a.starts_at), now, tz)) continue;
    const when = new Intl.DateTimeFormat(INTL_TAG[lang], {
      timeZone: tz, dateStyle: 'medium', timeStyle: 'short', numberingSystem: 'latn',
    } as Intl.DateTimeFormatOptions).format(new Date(a.starts_at));
    const service: string = service0?.name ?? '';
    const doctor: string = doctor0?.full_name ?? '';
    const clinic: string = clinic0?.name ?? '';

    const { channel } = await dispatch({
      clinicId: a.clinic_id,
      appointmentId: a.id,
      template: 'appointment_reminder',
      phone: a.patient_phone,
      text: `Hi ${a.patient_name}, reminder: your appointment with ${doctor} at ${clinic} is set for ${when}. Reply below to confirm, cancel or change it.`,
      buttons: [
        { id: `CONFIRM:${a.id}`, title: 'Confirm' },
        { id: `CANCEL:${a.id}`, title: 'Cancel' },
        { id: `MODIFY:${a.id}`, title: 'Change' },
      ],
      waTemplate: { name: WA_TEMPLATES.reminder, lang, params: [a.patient_name, service, doctor, when, clinic] },
    });

    if (channel) {
      await db().from('appointments').update({ reminded_at: now.toISOString() }).eq('id', a.id);
      sent++;
    } else {
      failed++;
    }
  }
  return { sent, failed };
}
