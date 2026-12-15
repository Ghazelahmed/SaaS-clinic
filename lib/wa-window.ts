/** Patients may confirm or cancel by WhatsApp only until this many hours before the visit. */
export const REPLY_CUTOFF_HOURS = 3;

/** The calendar day (YYYY-MM-DD) of an instant, as seen in the clinic's time zone. */
export function localDay(instant: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(instant);
}

/**
 * True when a WhatsApp confirm or cancel is still allowed:
 * the visit is today in the clinic's time zone, and now is at least REPLY_CUTOFF_HOURS before the start.
 */
export function isWithinReplyWindow(startsAt: Date, now: Date, timezone: string): boolean {
  if (localDay(startsAt, timezone) !== localDay(now, timezone)) return false;
  return now.getTime() <= startsAt.getTime() - REPLY_CUTOFF_HOURS * 3600_000;
}

/** Reminders are not sent before this hour of the clinic's day, unless the visit is close. */
export const REMINDER_EARLIEST_HOUR = 8;

/** The hour (0-23) of an instant in the clinic's time zone. */
export function localHour(instant: Date, timezone: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: 'numeric', hourCycle: 'h23' }).format(instant));
}

/**
 * True when the visit-day reminder should go out now. It goes out only inside the reply window,
 * so its Confirm, Cancel and Modify buttons always work. From REMINDER_EARLIEST_HOUR onwards,
 * or earlier when the visit starts within 8 hours.
 */
export function reminderDue(startsAt: Date, now: Date, timezone: string): boolean {
  if (!isWithinReplyWindow(startsAt, now, timezone)) return false;
  const closeToVisit = startsAt.getTime() - now.getTime() < 8 * 3600_000;
  return closeToVisit || localHour(now, timezone) >= REMINDER_EARLIEST_HOUR;
}

/** True while a patient may still move a visit on the manage page: it is at least REPLY_CUTOFF_HOURS away, on any day. */
export function isBeyondChangeCutoff(startsAt: Date, now: Date): boolean {
  return now.getTime() <= startsAt.getTime() - REPLY_CUTOFF_HOURS * 3600_000;
}
