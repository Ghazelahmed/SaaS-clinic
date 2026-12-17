// Reminder times a patient can choose for a visit in their own calendar. Safe on server and client.
import type { MessageKey } from './i18n/messages';

/** Minutes before the visit. 0 means no reminder. */
export const REMINDER_OPTIONS = [0, 30, 60, 120, 1440] as const;
export type ReminderMinutes = (typeof REMINDER_OPTIONS)[number];

export const REMINDER_KEY: Record<ReminderMinutes, MessageKey> = {
  0: 'booking.rem0',
  30: 'booking.rem30',
  60: 'booking.rem60',
  120: 'booking.rem120',
  1440: 'booking.rem1440',
};

export function isReminderMinutes(v: unknown): v is ReminderMinutes {
  return typeof v === 'number' && (REMINDER_OPTIONS as readonly number[]).includes(v);
}
