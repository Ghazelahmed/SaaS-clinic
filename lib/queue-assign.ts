/**
 * Pure rules for choosing a doctor for a walk-in patient. No database access, so they can be unit tested.
 */
export interface Candidate { id: string; name: string; held: number }

/** The on-duty doctor holding the fewest patients right now. Ties go to name order. Null when nobody is on duty. */
export function pickDoctor(candidates: Candidate[]): Candidate | null {
  if (candidates.length === 0) return null;
  return [...candidates].sort((a, b) => a.held - b.held || a.name.localeCompare(b.name))[0];
}

/** True when working hours contain at least one range for this weekday (0 = Sunday). */
export function worksOn(workingHours: unknown, weekday: number): boolean {
  if (!workingHours || typeof workingHours !== 'object') return false;
  const ranges = (workingHours as Record<string, unknown>)[String(weekday)];
  return Array.isArray(ranges) && ranges.length > 0;
}
