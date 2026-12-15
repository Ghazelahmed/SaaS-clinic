import 'server-only';
import { db } from './supabase';
import { zonedToUtc, weekdayOf, todayIn, isValidDateString, addDays } from './time';
import { CatalogueError } from './catalogue-admin';
import type { Ranges } from './catalogue';

const NOT_BILLED = new Set(['canceled', 'no_show']);

function nextDay(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

function formatRanges(ranges: Ranges) {
  return ranges.map(([s, e]) => `${s}–${e}`).join(', ');
}

export type DoctorState = 'working' | 'absent' | 'off' | 'inactive';

/** Everything the admin dashboard shows for today: doctors, absences, visits, waiting list and money. */
export async function buildOverview(clinic: { id: string; timezone: string }) {
  const tz = clinic.timezone;
  const today = todayIn(tz);
  const start = zonedToUtc(today, '00:00', tz).toISOString();
  const end = zonedToUtc(nextDay(today), '00:00', tz).toISOString();
  const weekday = String(weekdayOf(today));

  const [doctorsRes, deptRes, servicesRes, absRes, apptRes, waitRes, paidRes] = await Promise.all([
    db().from('doctors').select('id, full_name, speciality, room, department_id, slot_minutes, active, working_hours').eq('clinic_id', clinic.id).order('full_name'),
    db().from('departments').select('id, name, name_fr, name_ar').eq('clinic_id', clinic.id),
    db().from('services').select('id, name, name_fr, name_ar, price_cents, currency').eq('clinic_id', clinic.id),
    db().from('doctor_absences').select('id, doctor_id, reason').eq('clinic_id', clinic.id).eq('absence_date', today),
    db().from('appointments')
      .select('id, doctor_id, service_id, status, starts_at, ends_at, patient_name, source, discount_cents')
      .eq('clinic_id', clinic.id).gte('starts_at', start).lt('starts_at', end).order('starts_at'),
    db().from('waitlist').select('id', { count: 'exact', head: true }).eq('clinic_id', clinic.id).eq('status', 'waiting'),
    db().from('payments').select('amount_cents').eq('clinic_id', clinic.id).gte('paid_at', start).lt('paid_at', end),
  ]);
  for (const r of [doctorsRes, deptRes, servicesRes, absRes, apptRes, paidRes]) if (r.error) throw r.error;

  const depts = new Map((deptRes.data ?? []).map((d) => [d.id, d]));
  const services = new Map((servicesRes.data ?? []).map((s) => [s.id, s]));
  const absences = new Map((absRes.data ?? []).map((a) => [a.doctor_id, a]));
  const appts = apptRes.data ?? [];
  const now = Date.now();

  const doctors = (doctorsRes.data ?? []).map((d) => {
    const ranges: Ranges = (d.working_hours as Record<string, Ranges> | null)?.[weekday] ?? [];
    // Each working range counts on its own, so a lunch break (the gap between ranges) is never counted.
    const capacity = d.slot_minutes > 0
      ? ranges.reduce((sum, [s, e]) => sum + Math.floor((toMin(e) - toMin(s)) / d.slot_minutes), 0)
      : 0;
    const visits = appts.filter((a) => a.doctor_id === d.id);
    const booked = visits.filter((a) => !NOT_BILLED.has(a.status)).length;
    const absence = absences.get(d.id);
    const state: DoctorState = !d.active ? 'inactive' : absence ? 'absent' : ranges.length === 0 ? 'off' : 'working';
    const next = visits.find((a) => a.status === 'scheduled' && new Date(a.starts_at).getTime() >= now - 30 * 60e3) ?? null;
    return {
      id: d.id,
      name: d.full_name,
      speciality: d.speciality ?? null,
      department: depts.get(d.department_id)?.name ?? '—',
      department_fr: depts.get(d.department_id)?.name_fr ?? null,
      department_ar: depts.get(d.department_id)?.name_ar ?? null,
      room: d.room ?? null,
      state,
      absence_id: absence?.id ?? null,
      absence_reason: absence?.reason ?? null,
      hours_today: formatRanges(ranges),
      capacity,
      booked,
      free: Math.max(0, capacity - booked),
      done: visits.filter((a) => a.status === 'completed').length,
      next_starts_at: next?.starts_at ?? null,
      next_patient: next?.patient_name ?? null,
    };
  });

  const rows = appts.map((a) => {
    const svc = services.get(a.service_id);
    const doc = (doctorsRes.data ?? []).find((d) => d.id === a.doctor_id);
    return {
      id: a.id,
      starts_at: a.starts_at,
      patient_name: a.patient_name,
      doctor: doc?.full_name ?? '—',
      service: svc?.name ?? '—',
      service_fr: svc?.name_fr ?? null,
      service_ar: svc?.name_ar ?? null,
      status: a.status,
      source: a.source,
      price_cents: Math.max(0, (svc?.price_cents ?? 0) - (a.discount_cents ?? 0)),
      currency: svc?.currency ?? 'DZD',
    };
  });

  const byStatus: Record<string, number> = {};
  let expected = 0;
  for (const r of rows) {
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    if (!NOT_BILLED.has(r.status)) expected += r.price_cents;
  }
  const collected = (paidRes.data ?? []).reduce((sum, p) => sum + p.amount_cents, 0);

  return {
    date: today,
    timezone: tz,
    currency: rows[0]?.currency ?? (servicesRes.data?.[0]?.currency ?? 'DZD'),
    kpis: {
      visits: rows.filter((r) => !NOT_BILLED.has(r.status)).length,
      by_status: byStatus,
      doctors_total: doctors.length,
      doctors_working: doctors.filter((d) => d.state === 'working').length,
      doctors_absent: doctors.filter((d) => d.state === 'absent').length,
      doctors_off: doctors.filter((d) => d.state === 'off').length,
      free_slots: doctors.filter((d) => d.state === 'working').reduce((s, d) => s + d.free, 0),
      waiting_list: waitRes.count ?? 0,
      collected_cents: collected,
      expected_cents: expected,
    },
    doctors,
    visits: rows,
  };
}

/** Marks a doctor absent for a day. Replaces any earlier absence for that day. */
export async function markAbsent(clinicId: string, raw: Record<string, unknown>) {
  const doctorId = typeof raw.doctor_id === 'string' ? raw.doctor_id : '';
  if (!doctorId) throw new CatalogueError('Choose a doctor');
  const date = typeof raw.date === 'string' && raw.date ? raw.date : todayIn('UTC');
  if (!isValidDateString(date)) throw new CatalogueError('Invalid date');
  const until = typeof raw.until === 'string' && raw.until ? raw.until : date;
  if (!isValidDateString(until) || until < date) throw new CatalogueError('The end date must be the same as or after the start date');
  const days = (Date.parse(`${until}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 864e5 + 1;
  if (days > 62) throw new CatalogueError('An absence can cover 62 days at most');
  const reason = typeof raw.reason === 'string' && raw.reason.trim() ? raw.reason.trim().slice(0, 120) : null;

  const { data: doctor } = await db().from('doctors').select('id').eq('id', doctorId).eq('clinic_id', clinicId).maybeSingle();
  if (!doctor) throw new CatalogueError('That doctor does not belong to this clinic');

  const dates = Array.from({ length: days }, (_, i) => addDays(date, i));
  const { data, error } = await db()
    .from('doctor_absences')
    .upsert(dates.map((d) => ({ clinic_id: clinicId, doctor_id: doctorId, absence_date: d, reason })), { onConflict: 'clinic_id,doctor_id,absence_date' })
    .select('id, absence_date, reason')
    .order('absence_date');
  if (error) throw error;
  // Patients still waiting for this doctor go back to the department pool, so another doctor can take them.
  for (const d of dates) {
    const { error: releaseError } = await db()
      .from('queue_tickets').update({ doctor_id: null })
      .eq('clinic_id', clinicId).eq('doctor_id', doctorId).eq('issued_on', d).eq('status', 'waiting');
    if (releaseError) throw releaseError;
  }
  return { ...(data?.[0] ?? { id: '', absence_date: date, reason }), days, until };
}

/** Removes an absence, so the doctor is available again. */
export async function clearAbsence(clinicId: string, id: string) {
  const { error } = await db().from('doctor_absences').delete().eq('id', id).eq('clinic_id', clinicId);
  if (error) throw error;
  return { ok: true };
}
