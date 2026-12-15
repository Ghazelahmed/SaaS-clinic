import { priorityRank, type Priority } from './priority';
import { normalizePhone } from '@/lib/phone';
import 'server-only';
import { db } from './supabase';
import { dispatch } from './notify';
import { estimateWaitMinutes } from './slots';
import { todayIn, weekdayOf } from './time';
import { pickDoctor, worksOn } from './queue-assign';
import { BookingError } from './bookings';

export const AVG_CONSULT_MINUTES = 15; // used for "est. wait" until live durations are measured

export type TicketAction = 'call' | 'start' | 'arrive' | 'complete' | 'no_show';

const ACTIVE_STATUSES = ['waiting', 'called', 'in_consultation'] as const;

async function clinicOrThrow(clinicId: string) {
  const { data, error } = await db().from('clinics').select('id, name, timezone').eq('id', clinicId).single();
  if (error || !data) throw new BookingError('not_found', 'Clinic not found');
  return data;
}

const ACTIVE_FOR_DOCTOR = ['waiting', 'called', 'in_consultation'] as const;

/** On-duty doctors in a department today, with how many patients each holds right now. */
async function dutyLoad(clinicId: string, departmentId: string, day: string) {
  const [{ data: doctors }, { data: absent }] = await Promise.all([
    db().from('doctors').select('id, full_name, working_hours').eq('clinic_id', clinicId).eq('department_id', departmentId).eq('active', true),
    db().from('doctor_absences').select('doctor_id').eq('clinic_id', clinicId).eq('absence_date', day),
  ]);
  const weekday = weekdayOf(day);
  const absentIds = new Set((absent ?? []).map((a) => a.doctor_id));
  const onDuty = (doctors ?? []).filter((d) => !absentIds.has(d.id) && worksOn(d.working_hours, weekday));
  if (onDuty.length === 0) return [];
  const { data: held, error } = await db()
    .from('queue_tickets').select('doctor_id')
    .eq('clinic_id', clinicId).eq('issued_on', day)
    .in('doctor_id', onDuty.map((d) => d.id))
    .in('status', [...ACTIVE_FOR_DOCTOR]);
  if (error) throw error;
  const count = new Map<string, number>();
  for (const h of held ?? []) if (h.doctor_id) count.set(h.doctor_id, (count.get(h.doctor_id) ?? 0) + 1);
  return onDuty.map((d) => ({ id: d.id, name: d.full_name, held: count.get(d.id) ?? 0 }));
}

/**
 * Issues a walk-in ticket. No phone number is needed: name, ID number and age are enough.
 * With no doctor chosen, the ticket goes to the on-duty doctor holding the fewest patients.
 * If nobody is on duty, any doctor in the department takes it.
 */
export async function issueWalkInTicket(input: {
  clinicId: string;
  departmentId: string;
  doctorId?: string | null;
  patientName: string;
  patientIdNumber: string;
  patientAge: number | string;
  patientPhone?: string | null;
  priority: Priority;
}) {
  const name = input.patientName.trim();
  if (name.length < 2 || name.length > 80) throw new BookingError('invalid', 'Enter the patient name (2 to 80 characters)');
  const idNumber = input.patientIdNumber.trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,20}$/.test(idNumber)) throw new BookingError('invalid', 'Enter the ID number (4 to 20 letters or digits)');
  const age = Number(input.patientAge);
  if (!Number.isInteger(age) || age < 0 || age > 120) throw new BookingError('invalid', 'Enter a valid age (0 to 120)');
  let phone: string | null = null;
  if (input.patientPhone && input.patientPhone.trim()) {
    phone = normalizePhone(input.patientPhone);
    if (!phone) throw new BookingError('invalid', 'The phone number is not valid. Leave it empty if the patient has none.');
  }

  const clinic = await clinicOrThrow(input.clinicId);
  const { data: dept } = await db().from('departments').select('id, name, code').eq('id', input.departmentId).eq('clinic_id', input.clinicId).single();
  if (!dept) throw new BookingError('not_found', 'Department not found');

  const day = todayIn(clinic.timezone);
  const available = await dutyLoad(clinic.id, dept.id, day);
  let doctor: { id: string; name: string; held: number } | null = null;
  if (input.doctorId) {
    doctor = available.find((d) => d.id === input.doctorId) ?? null;
    if (!doctor) {
      const { data: doc } = await db().from('doctors').select('full_name, department_id').eq('id', input.doctorId).eq('clinic_id', input.clinicId).maybeSingle();
      if (!doc || doc.department_id !== dept.id) throw new BookingError('invalid', 'Doctor is not in this department');
      throw new BookingError('invalid', `${doc.full_name} is not on duty today. Choose another doctor or leave it to the next free one.`);
    }
  } else {
    doctor = pickDoctor(available);
  }

  const { data: seq, error: seqErr } = await db().rpc('issue_queue_number', { p_department: dept.id, p_day: day });
  if (seqErr) throw seqErr;
  const n = Number(seq);
  const queueCode = `${dept.code}-${String(n).padStart(3, '0')}`;

  // People ahead: tickets at the same or a higher priority are in front; lower ones wait behind.
  const { data: waiting } = await db()
    .from('queue_tickets')
    .select('priority')
    .eq('clinic_id', input.clinicId)
    .eq('department_id', dept.id)
    .eq('issued_on', day)
    .eq('status', 'waiting');
  const ahead = (waiting ?? []).filter((t) => priorityRank(t.priority) >= priorityRank(input.priority)).length;

  const { data: ticket, error } = await db()
    .from('queue_tickets')
    .insert({
      clinic_id: input.clinicId,
      department_id: dept.id,
      doctor_id: doctor?.id ?? null,
      issued_on: day,
      sequence_no: n,
      queue_code: queueCode,
      patient_name: name,
      patient_phone: phone,
      patient_id_number: idNumber,
      patient_age: age,
      priority: input.priority,
      status: 'waiting',
      estimated_wait_minutes: estimateWaitMinutes(ahead, AVG_CONSULT_MINUTES),
    })
    .select('*')
    .single();
  if (error) throw error;

  return {
    ...ticket,
    clinicName: clinic.name,
    departmentName: dept.name,
    doctorName: doctor?.name ?? null,
    assignedAutomatically: !input.doctorId,
    peopleAhead: ahead,
  };
}

/** Next patient for a doctor: most urgent first, then first come. Also covers unassigned department tickets. */
export async function callNextForDoctor(clinicId: string, doctorId: string) {
  const clinic = await clinicOrThrow(clinicId);
  const { data: doctor } = await db().from('doctors').select('id, full_name, department_id, room').eq('id', doctorId).eq('clinic_id', clinicId).single();
  if (!doctor) throw new BookingError('not_found', 'Doctor not found');

  const { data: next } = await db()
    .from('queue_tickets')
    .select('*')
    .eq('clinic_id', clinicId)
    .eq('issued_on', todayIn(clinic.timezone))
    .eq('department_id', doctor.department_id)
    .eq('status', 'waiting')
    .or(`doctor_id.eq.${doctor.id},doctor_id.is.null`)
    .order('priority', { ascending: false })
    .order('sequence_no', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!next) return null;

  const { data: called, error } = await db()
    .from('queue_tickets')
    .update({ status: 'called', called_at: new Date().toISOString(), doctor_id: doctor.id })
    .eq('id', next.id)
    .eq('status', 'waiting')
    .select('*')
    .single();
  if (error) throw error;

  if (called.patient_phone) {
    await dispatch({
      clinicId,
      template: 'your_turn',
      phone: called.patient_phone,
      text: `Hi ${called.patient_name}, please come to ${doctor.room ?? 'the consultation room'} with ${doctor.full_name}. Your number is ${called.queue_code}.`,
    });
  }

  return { ...called, doctorName: doctor.full_name, room: doctor.room };
}

/** Moves a ticket through its lifecycle and keeps a linked appointment in step. */
export async function applyTicketAction(clinicId: string, ticketId: string, action: TicketAction) {
  const { data: t } = await db().from('queue_tickets').select('id, appointment_id, status').eq('id', ticketId).eq('clinic_id', clinicId).single();
  if (!t) throw new BookingError('not_found', 'Ticket not found');

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {};
  let apptStatus: 'checked_in' | 'in_consultation' | 'completed' | 'no_show' | null = null;

  switch (action) {
    case 'call':
      patch.status = 'called';
      patch.called_at = now;
      break;
    case 'start':
      patch.status = 'in_consultation';
      apptStatus = 'in_consultation';
      break;
    case 'arrive':
      // Patient is physically present. Ticket stays in the queue, appointment is checked in.
      apptStatus = 'checked_in';
      break;
    case 'complete':
      patch.status = 'completed';
      patch.completed_at = now;
      patch.patient_id_number = null; // ID number is only needed while the patient is in the queue
      apptStatus = 'completed';
      break;
    case 'no_show':
      patch.status = 'no_show';
      patch.patient_id_number = null;
      apptStatus = 'no_show';
      break;
  }

  if (Object.keys(patch).length) {
    const { error } = await db().from('queue_tickets').update(patch).eq('id', ticketId).eq('clinic_id', clinicId);
    if (error) throw error;
  }
  if (apptStatus && t.appointment_id) {
    await db().from('appointments').update({ status: apptStatus }).eq('id', t.appointment_id).eq('clinic_id', clinicId);
  }
  return { ok: true };
}

/** Today's live queue for the reception board. Staff-only route. */
export async function listTodayQueue(clinicId: string) {
  const clinic = await clinicOrThrow(clinicId);
  const { data, error } = await db()
    .from('queue_tickets')
    .select('id, queue_code, patient_name, patient_phone, priority, status, department_id, doctor_id, estimated_wait_minutes, sequence_no, created_at')
    .eq('clinic_id', clinicId)
    .eq('issued_on', todayIn(clinic.timezone))
    .in('status', [...ACTIVE_STATUSES])
    .order('priority', { ascending: false })
    .order('sequence_no', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

