import { normalizePhone } from '@/lib/phone';
import 'server-only';
import { db } from './supabase';
import { dispatch } from './notify';
import { estimateWaitMinutes } from './slots';
import { todayIn } from './time';
import { BookingError } from './bookings';

export const AVG_CONSULT_MINUTES = 15; // used for "est. wait" until live durations are measured

export type TicketAction = 'call' | 'start' | 'arrive' | 'complete' | 'no_show';

const ACTIVE_STATUSES = ['waiting', 'called', 'in_consultation'] as const;

async function clinicOrThrow(clinicId: string) {
  const { data, error } = await db().from('clinics').select('id, name, timezone').eq('id', clinicId).single();
  if (error || !data) throw new BookingError('not_found', 'Clinic not found');
  return data;
}

/** Issues a walk-in or triage ticket with the next number for the department today. */
export async function issueWalkInTicket(input: {
  clinicId: string;
  departmentId: string;
  doctorId?: string | null;
  patientName: string;
  patientPhone: string;
  priority: 'normal' | 'urgent';
}) {
  if (!input.patientName.trim()) throw new BookingError('invalid', 'Patient name is required');
  const normalizedPhone = normalizePhone(input.patientPhone);
  if (!normalizedPhone) throw new BookingError('invalid', 'Phone must be a valid number');
  input.patientPhone = normalizedPhone;

  const clinic = await clinicOrThrow(input.clinicId);
  const { data: dept } = await db().from('departments').select('id, name, code').eq('id', input.departmentId).eq('clinic_id', input.clinicId).single();
  if (!dept) throw new BookingError('not_found', 'Department not found');

  let doctorName: string | null = null;
  if (input.doctorId) {
    const { data: doc } = await db().from('doctors').select('full_name, department_id').eq('id', input.doctorId).eq('clinic_id', input.clinicId).single();
    if (!doc || doc.department_id !== dept.id) throw new BookingError('invalid', 'Doctor is not in this department');
    doctorName = doc.full_name;
  }

  const day = todayIn(clinic.timezone);
  const { data: seq, error: seqErr } = await db().rpc('issue_queue_number', { p_department: dept.id, p_day: day });
  if (seqErr) throw seqErr;
  const n = Number(seq);
  const queueCode = `${dept.code}-${String(n).padStart(3, '0')}`;

  // People ahead: urgent tickets jump the queue; normal tickets wait behind everyone waiting.
  const { data: waiting } = await db()
    .from('queue_tickets')
    .select('priority')
    .eq('clinic_id', input.clinicId)
    .eq('department_id', dept.id)
    .eq('issued_on', day)
    .eq('status', 'waiting');
  const ahead = (waiting ?? []).filter((t) => input.priority === 'normal' || t.priority === 'urgent').length;

  const { data: ticket, error } = await db()
    .from('queue_tickets')
    .insert({
      clinic_id: input.clinicId,
      department_id: dept.id,
      doctor_id: input.doctorId ?? null,
      issued_on: day,
      sequence_no: n,
      queue_code: queueCode,
      patient_name: input.patientName.trim(),
      patient_phone: input.patientPhone,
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
    doctorName,
    peopleAhead: ahead,
  };
}

/** Next patient for a doctor: urgent first, then first come. Also covers unassigned department tickets. */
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

  await dispatch({
    clinicId,
    template: 'your_turn',
    phone: called.patient_phone,
    text: `Hi ${called.patient_name}, please come to ${doctor.room ?? 'the consultation room'} with ${doctor.full_name}. Your number is ${called.queue_code}.`,
  });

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
      apptStatus = 'completed';
      break;
    case 'no_show':
      patch.status = 'no_show';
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

