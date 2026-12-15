/**
 * Pure validation and formatting for the admin catalogue (doctors, services, working hours).
 * No database access here, so it can be unit tested.
 */

export const DAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export type Ranges = [string, string][];
type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "09:00-13:00, 14:00-18:00" -> [["09:00","13:00"],["14:00","18:00"]]. Empty text means closed. */
export function parseRanges(text: string): Result<Ranges> {
  const trimmed = text.trim();
  if (!trimmed) return { ok: true, value: [] };
  const value: Ranges = [];
  for (const raw of trimmed.split(',')) {
    const part = raw.trim();
    const m = part.match(/^(\S+)\s*-\s*(\S+)$/);
    if (!m || !HHMM.test(m[1]) || !HHMM.test(m[2])) {
      return { ok: false, error: `Use HH:MM-HH:MM, for example 09:00-13:00 (got "${part}")` };
    }
    if (m[1] >= m[2]) return { ok: false, error: `The end must be after the start: ${part}` };
    value.push([m[1], m[2]]);
  }
  value.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (let i = 1; i < value.length; i++) {
    if (value[i][0] < value[i - 1][1]) return { ok: false, error: 'Time ranges overlap' };
  }
  return { ok: true, value };
}

export function formatRanges(ranges: Ranges | undefined): string {
  return (ranges ?? []).map(([s, e]) => `${s}-${e}`).join(', ');
}

/** Seven text fields (Sunday first) to the stored working_hours object. Empty days are left out. */
export function workingHoursFromTexts(texts: string[]): Result<Record<string, Ranges>> {
  if (texts.length !== 7) return { ok: false, error: 'Working hours need seven days' };
  const value: Record<string, Ranges> = {};
  for (let d = 0; d < 7; d++) {
    const r = parseRanges(texts[d] ?? '');
    if (!r.ok) return { ok: false, error: `${DAY_LABELS[d]}: ${r.error}` };
    if (r.value.length > 0) value[String(d)] = r.value;
  }
  return { ok: true, value };
}

/** Stored working_hours object to seven text fields (Sunday first). */
export function textsFromWorkingHours(hours: Record<string, Ranges> | null | undefined): string[] {
  return Array.from({ length: 7 }, (_, d) => formatRanges(hours?.[String(d)]));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(v: unknown, min: number, max: number, label: string): Result<string> {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max) return { ok: false, error: `${label} must be ${min} to ${max} characters` };
  return { ok: true, value: s };
}

function int(v: unknown, min: number, max: number, label: string): Result<number> {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) return { ok: false, error: `${label} must be a whole number from ${min} to ${max}` };
  return { ok: true, value: n };
}

export interface DoctorInput {
  full_name: string;
  room: string | null;
  department_id: string;
  slot_minutes: number;
  active: boolean;
  working_hours: Record<string, Ranges>;
  speciality: string | null;
}

export function checkDoctor(v: Record<string, unknown>): Result<DoctorInput> {
  const name = text(v.full_name, 2, 120, 'Name');
  if (!name.ok) return name;
  const deptId = typeof v.department_id === 'string' && UUID.test(v.department_id) ? v.department_id : null;
  if (!deptId) return { ok: false, error: 'Choose a department' };
  const slot = int(v.slot_minutes, 5, 60, 'Slot length');
  if (!slot.ok) return slot;
  const room = typeof v.room === 'string' && v.room.trim() ? v.room.trim().slice(0, 40) : null;
  const hours = Array.isArray(v.working_hours_text)
    ? workingHoursFromTexts(v.working_hours_text.map((x) => String(x ?? '')))
    : ((v.working_hours && typeof v.working_hours === 'object') ? { ok: true as const, value: v.working_hours as Record<string, Ranges> } : { ok: true as const, value: {} });
  if (!hours.ok) return hours;
  const speciality = typeof v.speciality === 'string' && v.speciality.trim() ? v.speciality.trim().slice(0, 80) : null;
  return {
    ok: true,
    value: { full_name: name.value, room, department_id: deptId, slot_minutes: slot.value, active: v.active !== false, working_hours: hours.value, speciality },
  };
}

export interface ServiceInput {
  name: string;
  name_fr: string | null;
  name_ar: string | null;
  department_id: string;
  duration_minutes: number;
  price_cents: number;
  active: boolean;
}

export function checkService(v: Record<string, unknown>): Result<ServiceInput> {
  const name = text(v.name, 2, 120, 'Name');
  if (!name.ok) return name;
  const deptId = typeof v.department_id === 'string' && UUID.test(v.department_id) ? v.department_id : null;
  if (!deptId) return { ok: false, error: 'Choose a department' };
  const duration = int(v.duration_minutes, 5, 480, 'Duration (minutes)');
  if (!duration.ok) return duration;
  const price = Number(v.price ?? 0);
  if (!Number.isFinite(price) || price < 0 || price > 10_000_000) return { ok: false, error: 'Price must be 0 or more' };
  return {
    ok: true,
    value: {
      name: name.value, name_fr: optionalName(v.name_fr, 120), name_ar: optionalName(v.name_ar, 120),
      department_id: deptId, duration_minutes: duration.value,
      price_cents: Math.round(price * 100), active: v.active !== false,
    },
  };
}

/** Optional translated name. Empty means no translation was entered. */
function optionalName(v: unknown, max: number): string | null {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? s.slice(0, max) : null;
}

export interface DepartmentInput { name: string; code: string; name_fr: string | null; name_ar: string | null }

/** A department needs a name and a single letter. The letter prefixes queue numbers, such as D-014. */
export function checkDepartment(v: Record<string, unknown>): Result<DepartmentInput> {
  const name = text(v.name, 2, 60, 'Name');
  if (!name.ok) return name;
  const code = typeof v.code === 'string' ? v.code.trim().toUpperCase() : '';
  if (!/^[A-Z]$/.test(code)) return { ok: false, error: 'The code must be one letter, A to Z. It prefixes queue numbers.' };
  return {
    ok: true,
    value: { name: name.value, code, name_fr: optionalName(v.name_fr, 60), name_ar: optionalName(v.name_ar, 60) },
  };
}

/**
 * Copies one text value into the chosen days of a week (Sunday = 0).
 * Used by the doctor editor so one set of hours can fill several days at once.
 */
export function fillDays(texts: string[], value: string, days: number[]): string[] {
  return Array.from({ length: 7 }, (_, d) => (days.includes(d) ? value : (texts[d] ?? '')));
}
