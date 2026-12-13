import { weekdayOf, zonedToUtc } from './time';

/** Keys: "0" (Sunday) to "6" (Saturday). Values: [start, end] pairs in clinic-local "HH:MM". */
export type WorkingHours = Record<string, [string, string][]>;

export interface BookedInterval {
  startsAt: Date;
  endsAt: Date;
}

export interface SlotInput {
  date: string; // "YYYY-MM-DD" in clinic timezone
  timezone: string;
  workingHours: WorkingHours;
  slotMinutes: number; // grid step, e.g. 15
  durationMinutes: number; // service length, e.g. 30 or 60
  booked: BookedInterval[]; // non-canceled bookings for this doctor
  now: Date;
  minLeadMinutes?: number; // don't offer slots that start sooner than this
}

export interface Slot {
  startsAt: string; // ISO UTC
  endsAt: string; // ISO UTC
  label: string; // clinic-local "HH:MM"
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToHhmm(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Returns bookable start times for one doctor on one day.
 * A slot is offered only if the whole service fits inside a working interval,
 * does not overlap an existing booking, and starts after the lead time.
 */
export function computeSlots(input: SlotInput): Slot[] {
  const { date, timezone, workingHours, slotMinutes, durationMinutes, booked, now } = input;
  const minLead = input.minLeadMinutes ?? 0;

  if (slotMinutes <= 0 || durationMinutes <= 0) return [];

  const intervals = workingHours[String(weekdayOf(date))] ?? [];
  const earliest = now.getTime() + minLead * 60_000;
  const slots: Slot[] = [];

  for (const [from, to] of intervals) {
    const windowStart = hhmmToMinutes(from);
    const windowEnd = hhmmToMinutes(to);

    for (let t = windowStart; t + durationMinutes <= windowEnd; t += slotMinutes) {
      const startsAt = zonedToUtc(date, minutesToHhmm(t), timezone);
      const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);

      if (startsAt.getTime() < earliest) continue;

      const clashes = booked.some(
        (b) => startsAt < b.endsAt && endsAt > b.startsAt, // half-open overlap, same rule as the DB
      );
      if (clashes) continue;

      slots.push({
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        label: minutesToHhmm(t),
      });
    }
  }

  return slots.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

/** Estimated wait for a queue position, given average consultation minutes. */
export function estimateWaitMinutes(peopleAhead: number, avgConsultMinutes: number): number {
  return Math.max(0, Math.round(peopleAhead * avgConsultMinutes));
}
