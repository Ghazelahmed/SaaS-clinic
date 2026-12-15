import { normalizePhone } from '@/lib/phone';
import 'server-only';
import { db } from './supabase';
import { computeSlots, type WorkingHours } from './slots';
import { dispatch, WA_TEMPLATES } from './notify';
import { todayIn, isValidDateString, zonedToUtc } from './time';
import { localDay } from './wa-window';
import { sanitizeSettings } from './settings';

export class BookingError extends Error {
  constructor(public code: 'invalid' | 'not_found' | 'slot_taken' | 'slot_unavailable' | 'expired' | 'conflict', message: string) {
    super(message);
  }
}

const WAITLIST_OFFER_MINUTES = 30;
const WAITLIST_OFFER_COUNT = 3;

interface NewBooking {
  clinicId: string;
  doctorId: string;
  serviceId: string;
  date: string; // clinic-local "YYYY-MM-DD"
  startsAt: string; // ISO, must match a slot returned by computeSlots
  patientName: string;
  patientPhone: string;
  notes?: string;
  source?: 'online' | 'staff' | 'walk_in' | 'follow_up';
  locale?: 'en' | 'fr' | 'ar';
}

async function loadDoctorAndService(clinicId: string, doctorId: string, serviceId: string) {
  const [{ data: doctor }, { data: service }] = await Promise.all([
    db().from('doctors').select('id, full_name, working_hours, slot_minutes, department_id, active').eq('id', doctorId).eq('clinic_id', clinicId).maybeSingle(),
    db().from('services').select('id, name, duration_minutes, department_id, active').eq('id', serviceId).eq('clinic_id', clinicId).maybeSingle(),
  ]);
  if (!doctor || !doctor.active || !service || !service.active) throw new BookingError('not_found', 'Doctor or service not found');
  if (doctor.department_id !== service.department_id) throw new BookingError('invalid', 'Service does not belong to this doctor');
  return { doctor, service };
}

/** Returns the doctor's bookable (non-canceled) intervals around a given date. */
async function bookedIntervals(doctorId: string, date: string) {
  const from = new Date(new Date(`${date}T00:00:00Z`).getTime() - 26 * 3600_000).toISOString();
  const to = new Date(new Date(`${date}T00:00:00Z`).getTime() + 50 * 3600_000).toISOString();
  const { data, error } = await db()
    .from('appointments')
    .select('starts_at, ends_at')
    .eq('doctor_id', doctorId)
    .not('status', 'in', '(canceled,no_show)')
    .gte('starts_at', from)
    .lt('starts_at', to);
  if (error) throw error;
  return (data ?? []).map((r) => ({ startsAt: new Date(r.starts_at), endsAt: new Date(r.ends_at) }));
}

/** Recomputes slots for the day and confirms the requested start is still free. */
async function assertSlotFree(args: {
  timezone: string;
  date: string;
  doctor: { working_hours: unknown; slot_minutes: number; id: string };
  durationMinutes: number;
  startsAt: string;
  minLeadMinutes: number;
}) {
  const slots = computeSlots({
    date: args.date,
    timezone: args.timezone,
    workingHours: (args.doctor.working_hours ?? {}) as WorkingHours,
    slotMinutes: args.doctor.slot_minutes,
    durationMinutes: args.durationMinutes,
    booked: await bookedIntervals(args.doctor.id, args.date),
    now: new Date(),
    minLeadMinutes: args.minLeadMinutes,
  });
  if (!slots.some((s) => s.startsAt === new Date(args.startsAt).toISOString())) {
    throw new BookingError('slot_unavailable', 'That time is no longer available');
  }
}

function formatWhen(iso: string, tz: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    timeZone: tz, weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

/** Creates a booking. The exclusion constraint in Postgres is the final guard against double-booking. */
export async function createBooking(input: NewBooking) {
  if (!isValidDateString(input.date)) throw new BookingError('invalid', 'Invalid date');
  if (!input.patientName.trim()) throw new BookingError('invalid', 'Patient name is required');
  const normalizedPhone = normalizePhone(input.patientPhone);
  if (!normalizedPhone) throw new BookingError('invalid', 'Phone must be a valid number, e.g. +213 555 123 456');
  input.patientPhone = normalizedPhone;

  const { data: clinic } = await db().from('clinics').select('id, timezone, name, settings').eq('id', input.clinicId).single();
  if (!clinic) throw new BookingError('not_found', 'Clinic not found');
  const rules = sanitizeSettings(clinic.settings).booking;

  const { doctor, service } = await loadDoctorAndService(input.clinicId, input.doctorId, input.serviceId);
  await assertSlotFree({
    timezone: clinic.timezone, date: input.date, doctor, durationMinutes: service.duration_minutes, startsAt: input.startsAt,
    minLeadMinutes: rules.minLeadMinutes,
  });

  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(startsAt.getTime() + service.duration_minutes * 60_000);

  const { data: appt, error } = await db()
    .from('appointments')
    .insert({
      clinic_id: input.clinicId,
      doctor_id: input.doctorId,
      service_id: input.serviceId,
      patient_name: input.patientName.trim(),
      patient_phone: input.patientPhone,
      notes: input.notes?.slice(0, 500) ?? null,
      source: input.source ?? 'online',
      locale: input.locale ?? 'en',
      status: 'scheduled',
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
    })
    .select('id, starts_at, ends_at, patient_name, patient_phone')
    .single();

  if (error) {
    if (error.code === '23P01') throw new BookingError('slot_taken', 'Another patient just took that slot');
    throw error;
  }

  const when = formatWhen(appt.starts_at, clinic.timezone);
  await dispatch({
    clinicId: input.clinicId,
    appointmentId: appt.id,
    template: 'booking_confirmation',
    waTemplate: { name: WA_TEMPLATES.confirmation, lang: input.locale ?? 'en', params: [appt.patient_name, service.name, doctor.full_name, when, clinic.name] },
    phone: appt.patient_phone,
    text: `Hi ${appt.patient_name}, your appointment with ${doctor.full_name} at ${clinic.name} is set for ${when} (${service.name}). We will send a reminder on the day of your visit so you can confirm, cancel or change it.`,
  });

  return { ...appt, doctorName: doctor.full_name, serviceName: service.name, timezone: clinic.timezone };
}

/**
 * Free start times for the same doctor and service as a visit, on the visit's own day.
 * Patients can only move a visit within the same day, the same window as cancelling.
 */
export async function freeSlotsForVisit(clinicId: string, appointmentId: string, dateOverride?: string): Promise<string[]> {
  const { data: appt, error } = await db()
    .from('appointments').select('id, doctor_id, service_id, starts_at, status')
    .eq('id', appointmentId).eq('clinic_id', clinicId).maybeSingle();
  if (error) throw error;
  if (!appt || appt.status !== 'scheduled') throw new BookingError('not_found', 'Visit not found');
  const { data: clinic } = await db().from('clinics').select('timezone, settings').eq('id', clinicId).single();
  if (!clinic) throw new BookingError('not_found', 'Clinic not found');
  const rules = sanitizeSettings(clinic.settings).booking;
  const { doctor, service } = await loadDoctorAndService(clinicId, appt.doctor_id, appt.service_id);
  if (dateOverride !== undefined && !isValidDateString(dateOverride)) throw new BookingError('invalid', 'Choose a valid date');
  const date = dateOverride ?? localDay(new Date(appt.starts_at), clinic.timezone);
  const slots = computeSlots({
    date, timezone: clinic.timezone, workingHours: (doctor.working_hours ?? {}) as WorkingHours,
    slotMinutes: doctor.slot_minutes, durationMinutes: service.duration_minutes,
    booked: await bookedIntervals(doctor.id, date), now: new Date(), minLeadMinutes: rules.minLeadMinutes,
  });
  return slots.map((s) => s.startsAt).filter((iso) => iso !== new Date(appt.starts_at).toISOString());
}

/** Moves a visit to another free time, on any day, then sends the patient the new time. */
export async function rescheduleAppointment(clinicId: string, appointmentId: string, startsAtIso: string) {
  const { data: appt, error } = await db()
    .from('appointments').select('id, doctor_id, service_id, starts_at, status, patient_name, patient_phone, locale')
    .eq('id', appointmentId).eq('clinic_id', clinicId).maybeSingle();
  if (error) throw error;
  if (!appt || appt.status !== 'scheduled') throw new BookingError('not_found', 'Visit not found');
  const { data: clinic } = await db().from('clinics').select('name, timezone, settings').eq('id', clinicId).single();
  if (!clinic) throw new BookingError('not_found', 'Clinic not found');
  const rules = sanitizeSettings(clinic.settings).booking;
  const { doctor, service } = await loadDoctorAndService(clinicId, appt.doctor_id, appt.service_id);

  const newStart = new Date(startsAtIso);
  if (Number.isNaN(newStart.getTime())) throw new BookingError('invalid', 'Invalid time');
  const day = localDay(newStart, clinic.timezone);
  await assertSlotFree({
    timezone: clinic.timezone, date: day, doctor, durationMinutes: service.duration_minutes,
    startsAt: newStart.toISOString(), minLeadMinutes: rules.minLeadMinutes,
  });

  const newEnd = new Date(newStart.getTime() + service.duration_minutes * 60_000);
  const { data: updated, error: upError } = await db()
    .from('appointments')
    .update({
      starts_at: newStart.toISOString(), ends_at: newEnd.toISOString(),
      reminded_at: null, patient_confirmed_at: null, modify_requested_at: null,
    })
    .eq('id', appointmentId).eq('clinic_id', clinicId).eq('status', 'scheduled')
    .select('id, starts_at')
    .single();
  if (upError) {
    if (upError.code === '23P01') throw new BookingError('slot_taken', 'Another patient just took that slot');
    throw upError;
  }

  const when = formatWhen(updated.starts_at, clinic.timezone);
  await dispatch({
    clinicId, appointmentId, template: 'visit_rescheduled',
    waTemplate: { name: WA_TEMPLATES.confirmation, lang: appt.locale ?? 'en', params: [appt.patient_name, service.name, doctor.full_name, when, clinic.name] },
    phone: appt.patient_phone,
    text: `Hi ${appt.patient_name}, your appointment with ${doctor.full_name} at ${clinic.name} has moved to ${when}.`,
  });
  return { id: updated.id, startsAt: updated.starts_at };
}

/**
 * Cancels an appointment, frees its slot, and offers it to the top waitlisted patients.
 * Returns how many offers were sent.
 */
export async function cancelAppointment(clinicId: string, appointmentId: string): Promise<{ offered: number }> {
  const { data: appt, error } = await db()
    .from('appointments')
    .update({ status: 'canceled' })
    .eq('id', appointmentId)
    .eq('clinic_id', clinicId)
    .in('status', ['scheduled', 'checked_in'])
    .select('id, doctor_id, service_id, starts_at, ends_at, patient_name')
    .maybeSingle();
  if (error) throw error;
  if (!appt) throw new BookingError('not_found', 'Appointment not found or already closed');

  const clinic = await getClinicBySlugById(clinicId);
  const date = todayIn(clinic.timezone, new Date(appt.starts_at));
  const offered = await offerFreedSlot({
    clinicId, doctorId: appt.doctor_id, serviceId: appt.service_id, date, startsAt: appt.starts_at, timezone: clinic.timezone,
  });
  return { offered };
}

async function getClinicBySlugById(clinicId: string) {
  const { data, error } = await db().from('clinics').select('id, timezone, name').eq('id', clinicId).single();
  if (error) throw error;
  return data;
}

async function offerFreedSlot(args: {
  clinicId: string; doctorId: string; serviceId: string; date: string; startsAt: string; timezone: string;
}): Promise<number> {
  const { data: candidates } = await db()
    .from('waitlist')
    .select('id, patient_phone, patient_name, locale')
    .eq('clinic_id', args.clinicId)
    .eq('doctor_id', args.doctorId)
    .eq('service_id', args.serviceId)
    .eq('preferred_date', args.date)
    .eq('status', 'waiting')
    .order('created_at', { ascending: true })
    .limit(WAITLIST_OFFER_COUNT);

  const { data: clinic } = await db().from('clinics').select('name').eq('id', args.clinicId).single();
  const expiresAt = new Date(Date.now() + WAITLIST_OFFER_MINUTES * 60_000).toISOString();
  const when = formatWhen(args.startsAt, args.timezone);
  let offered = 0;

  for (const w of candidates ?? []) {
    const { error } = await db()
      .from('waitlist')
      .update({ status: 'offered', offered_slot_start: args.startsAt, offer_expires_at: expiresAt })
      .eq('id', w.id)
      .eq('status', 'waiting');
    if (error) continue;

    await dispatch({
      clinicId: args.clinicId,
      waitlistId: w.id,
      template: 'waitlist_offer',
      waTemplate: { name: WA_TEMPLATES.waitlist, lang: w.locale ?? 'en', params: [w.patient_name, clinic?.name ?? 'the clinic', when, String(WAITLIST_OFFER_MINUTES)] },
      phone: w.patient_phone,
      text: `Hi ${w.patient_name}, a slot opened at ${clinic?.name ?? 'the clinic'} on ${when}. Tap below to claim it within ${WAITLIST_OFFER_MINUTES} minutes.`,
      buttons: [{ id: `CLAIM:${w.id}`, title: 'Claim slot' }],
    });
    offered++;
  }
  return offered;
}

/** First patient to claim wins. Everyone else's offer goes back to waiting. */
export async function claimWaitlistSlot(clinicId: string, waitlistId: string) {
  const { data: w } = await db()
    .from('waitlist')
    .select('*')
    .eq('id', waitlistId)
    .eq('clinic_id', clinicId)
    .single();
  if (!w || w.status !== 'offered' || !w.offered_slot_start) throw new BookingError('expired', 'This offer is no longer valid');
  if (w.offer_expires_at && new Date(w.offer_expires_at) < new Date()) {
    await db().from('waitlist').update({ status: 'expired' }).eq('id', waitlistId);
    throw new BookingError('expired', 'This offer has expired');
  }

  const { data: service } = await db().from('services').select('duration_minutes').eq('id', w.service_id).single();
  const startsAt = new Date(w.offered_slot_start);
  const endsAt = new Date(startsAt.getTime() + (service?.duration_minutes ?? 30) * 60_000);

  const { data: appt, error } = await db()
    .from('appointments')
    .insert({
      clinic_id: clinicId, doctor_id: w.doctor_id, service_id: w.service_id,
      patient_name: w.patient_name, patient_phone: w.patient_phone, source: 'online', status: 'scheduled',
      starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(),
    })
    .select('id')
    .single();

  if (error) {
    await db().from('waitlist').update({ status: 'expired' }).eq('id', waitlistId);
    if (error.code === '23P01') throw new BookingError('slot_taken', 'Slot already taken');
    throw error;
  }

  await db().from('waitlist').update({ status: 'claimed' }).eq('id', waitlistId);
  // Release the other offers for the same slot so they can be offered again later.
  await db()
    .from('waitlist')
    .update({ status: 'waiting', offered_slot_start: null, offer_expires_at: null })
    .eq('clinic_id', clinicId)
    .eq('status', 'offered')
    .eq('offered_slot_start', w.offered_slot_start)
    .neq('id', waitlistId);

  return { appointmentId: appt.id };
}

export async function setAppointmentStatus(clinicId: string, appointmentId: string, status: 'checked_in' | 'completed' | 'no_show') {
  const { error } = await db()
    .from('appointments')
    .update({ status })
    .eq('id', appointmentId)
    .eq('clinic_id', clinicId);
  if (error) throw error;
}

/** Doctor-wide delay notice to every patient still scheduled today. */
export async function broadcastDelay(clinicId: string, doctorId: string, minutes: number) {
  const clinic = await getClinicBySlugById(clinicId);
  const { data: doctor } = await db().from('doctors').select('full_name').eq('id', doctorId).eq('clinic_id', clinicId).single();
  const dayStart = zonedToUtc(todayIn(clinic.timezone), '00:00', clinic.timezone);
  const { data: rows } = await db()
    .from('appointments')
    .select('id, patient_name, patient_phone, starts_at, locale')
    .eq('clinic_id', clinicId)
    .eq('doctor_id', doctorId)
    .eq('status', 'scheduled')
    .gte('starts_at', dayStart.toISOString());

  let sent = 0;
  for (const a of rows ?? []) {
    await dispatch({
      clinicId, appointmentId: a.id, template: 'delay_notice', phone: a.patient_phone,
      waTemplate: { name: WA_TEMPLATES.delay, lang: a.locale ?? 'en', params: [a.patient_name, doctor?.full_name ?? 'your doctor', String(minutes)] },
      text: `Hi ${a.patient_name}, ${doctor?.full_name ?? 'your doctor'} is running about ${minutes} minutes behind today. Thank you for your patience.`,
    });
    sent++;
  }
  return { notified: sent };
}

/**
 * Puts a patient on the waitlist for a doctor, service and day. Called after the phone is verified.
 * If the patient is already waiting for the same doctor, service and day, that entry is returned, not duplicated.
 */
export async function joinWaitlist(input: {
  clinicId: string; doctorId: string; serviceId: string; date: string;
  patientName: string; patientPhone: string; locale?: 'en' | 'fr' | 'ar';
}): Promise<{ id: string; alreadyWaiting: boolean }> {
  if (!isValidDateString(input.date)) throw new BookingError('invalid', 'Choose a valid date');
  const name = input.patientName.trim();
  if (name.length < 2) throw new BookingError('invalid', 'Name is too short');

  const { data: doctor } = await db().from('doctors').select('id')
    .eq('id', input.doctorId).eq('clinic_id', input.clinicId).eq('active', true).maybeSingle();
  const { data: service } = await db().from('services').select('id')
    .eq('id', input.serviceId).eq('clinic_id', input.clinicId).eq('active', true).maybeSingle();
  if (!doctor || !service) throw new BookingError('not_found', 'That doctor or service is not available');

  const { data: existing } = await db().from('waitlist').select('id')
    .eq('clinic_id', input.clinicId).eq('doctor_id', input.doctorId).eq('service_id', input.serviceId)
    .eq('preferred_date', input.date).eq('patient_phone', input.patientPhone).eq('status', 'waiting')
    .maybeSingle();
  if (existing) return { id: existing.id, alreadyWaiting: true };

  const { data, error } = await db().from('waitlist').insert({
    clinic_id: input.clinicId, doctor_id: input.doctorId, service_id: input.serviceId,
    preferred_date: input.date, patient_name: name, patient_phone: input.patientPhone,
    locale: input.locale ?? 'en',
  }).select('id').single();
  if (error) throw error;
  return { id: data.id, alreadyWaiting: false };
}
