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
