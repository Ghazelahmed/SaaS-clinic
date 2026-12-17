import 'server-only';
import { randomBytes } from 'node:crypto';
import { db } from './supabase';
import { buildIcsCalendar, type IcsEvent } from './ics';
import { sanitizeSettings } from './settings';
import type { ReminderMinutes } from './calendar-reminders';

/** How far ahead the feed lists visits. */
const FEED_DAYS_AHEAD = 400;

export interface FeedRow { token: string; reminder_minutes: ReminderMinutes }

/** The patient's feed, created on first use. */
export async function getFeed(clinicId: string, phone: string): Promise<FeedRow> {
  const { data, error } = await db()
    .from('calendar_feeds').select('token, reminder_minutes')
    .eq('clinic_id', clinicId).eq('phone', phone).maybeSingle();
  if (error) throw error;
  if (data) return { token: data.token, reminder_minutes: data.reminder_minutes as ReminderMinutes };

  const token = randomBytes(24).toString('hex');
  const { data: created, error: insErr } = await db()
    .from('calendar_feeds').insert({ clinic_id: clinicId, phone, token, reminder_minutes: 60 })
    .select('token, reminder_minutes').single();
  if (insErr) throw insErr;
  return { token: created.token, reminder_minutes: created.reminder_minutes as ReminderMinutes };
}

/** Changes how long before each visit the patient's calendar reminds them. */
export async function setFeedReminder(clinicId: string, phone: string, minutes: ReminderMinutes): Promise<FeedRow> {
  await getFeed(clinicId, phone);
  const { data, error } = await db()
    .from('calendar_feeds').update({ reminder_minutes: minutes })
    .eq('clinic_id', clinicId).eq('phone', phone)
    .select('token, reminder_minutes').single();
  if (error) throw error;
  return { token: data.token, reminder_minutes: data.reminder_minutes as ReminderMinutes };
}

/**
 * The calendar file a patient's calendar app reads. It lists their upcoming visits at the clinic.
 * Returns null for an unknown token. When the clinic has turned calendar reminders off, the visits are
 * still listed but without alarms.
 */
export async function feedForToken(token: string): Promise<string | null> {
  const { data: feed, error } = await db()
    .from('calendar_feeds').select('clinic_id, phone, reminder_minutes').eq('token', token).maybeSingle();
  if (error) throw error;
  if (!feed) return null;

  const { data: clinic, error: clinicErr } = await db()
    .from('clinics').select('name, settings').eq('id', feed.clinic_id).single();
  if (clinicErr) throw clinicErr;

  const remindersOn = sanitizeSettings(clinic.settings).booking.calendarReminders;
  const alarms = remindersOn ? [feed.reminder_minutes as number] : [];

  const now = Date.now();
  const { data: apps, error: appErr } = await db()
    .from('appointments')
    .select('id, starts_at, ends_at, services(name), doctors(full_name)')
    .eq('clinic_id', feed.clinic_id)
    .eq('patient_phone', feed.phone)
    .eq('status', 'scheduled')
    .gte('starts_at', new Date(now - 864e5).toISOString())
    .lte('starts_at', new Date(now + FEED_DAYS_AHEAD * 864e5).toISOString())
    .order('starts_at')
    .limit(500);
  if (appErr) throw appErr;

  type Named = { name?: string; full_name?: string };
  const pick = <T,>(v: T | T[] | null | undefined): T | undefined => (Array.isArray(v) ? v[0] : (v ?? undefined));

  const events: IcsEvent[] = (apps ?? []).map((a) => {
    const svc = pick(a.services as unknown as Named | Named[] | null);
    const doc = pick(a.doctors as unknown as Named | Named[] | null);
    return {
      uid: a.id,
      startsAt: a.starts_at,
      endsAt: a.ends_at,
      summary: `${svc?.name ?? 'Appointment'} with ${doc?.full_name ?? 'your doctor'}`,
      location: clinic.name,
      alarms,
      alarmText: 'Appointment reminder',
    };
  });
  return buildIcsCalendar(events, clinic.name);
}
