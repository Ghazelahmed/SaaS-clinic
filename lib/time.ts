// Timezone helpers built on Intl, so no date library is needed.
// Clinic schedules are written in local clinic time and stored as timestamptz.

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = partsFormatterCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    partsFormatterCache.set(tz, f);
  }
  return f;
}

/** Offset in ms between a zone's wall clock and UTC at the given instant (wall - utc). */
export function tzOffsetMs(utcMs: number, tz: string): number {
  const parts = partsFormatter(tz).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Converts a wall-clock time in `tz` (date "YYYY-MM-DD", time "HH:MM") to a UTC instant.
 * Two passes make it correct on either side of a DST transition.
 */
export function zonedToUtc(date: string, hhmm: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  const wallAsUtc = Date.UTC(y, m - 1, d, h, mi);
  const first = wallAsUtc - tzOffsetMs(wallAsUtc, tz);
  const second = wallAsUtc - tzOffsetMs(first, tz);
  return new Date(second);
}

/** Day of week for a calendar date string, 0 = Sunday. Independent of server timezone. */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Today's date string ("YYYY-MM-DD") in the given timezone. */
export function todayIn(tz: string, now: Date = new Date()): string {
  const parts = partsFormatter(tz).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function isValidDateString(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Adds whole days to a YYYY-MM-DD date string (calendar arithmetic, no time zone). */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
}
