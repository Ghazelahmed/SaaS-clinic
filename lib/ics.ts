// RFC 5545 calendar files. Used for the "Add to calendar" download and the calendar subscription feed.
// Reminders are VALARM entries, so the patient's own calendar app shows the alert at the chosen time.

export interface IcsEvent {
  uid: string;
  startsAt: string;
  endsAt: string;
  summary: string;
  location?: string;
  description?: string;
  /** Reminder times, in minutes before the start. Empty or [0] means no reminder. */
  alarms?: number[];
  alarmText?: string;
}

function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function utcStamp(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/** ISO 8601 duration for a reminder: whole days as P1D, anything else in minutes. */
function triggerFor(minutesBefore: number): string {
  return minutesBefore % 1440 === 0 ? `-P${minutesBefore / 1440}D` : `-PT${minutesBefore}M`;
}

function eventLines(e: IcsEvent, stamp: string): string[] {
  const alarms = (e.alarms ?? []).filter((m) => m > 0);
  return [
    'BEGIN:VEVENT',
    `UID:${e.uid}@clinic-saas`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${utcStamp(e.startsAt)}`,
    `DTEND:${utcStamp(e.endsAt)}`,
    `SUMMARY:${escapeText(e.summary)}`,
    e.location ? `LOCATION:${escapeText(e.location)}` : '',
    e.description ? `DESCRIPTION:${escapeText(e.description)}` : '',
    ...alarms.flatMap((m) => [
      'BEGIN:VALARM',
      `TRIGGER:${triggerFor(m)}`,
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeText(e.alarmText ?? 'Appointment reminder')}`,
      'END:VALARM',
    ]),
    'END:VEVENT',
  ].filter(Boolean);
}

/** A calendar file holding any number of appointments. */
export function buildIcsCalendar(events: IcsEvent[], calendarName = 'Clinic appointments'): string {
  const stamp = utcStamp(new Date().toISOString());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Clinic SaaS//Booking//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${escapeText(calendarName)}`,
    ...events.flatMap((e) => eventLines(e, stamp)),
    'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}

/** One appointment. Defaults to a one-hour reminder, the same as before reminders could be chosen. */
export function buildIcs(args: IcsEvent): string {
  return buildIcsCalendar([{ ...args, alarms: args.alarms ?? [60] }]);
}
