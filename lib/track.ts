import 'server-only';
import { db } from './supabase';

/** Rough per-patient time used for the estimate on the tracking page. Replace with measured durations later. */
const AVG_CONSULT_MINUTES = 15;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Public view of one queue ticket, reached from the QR code on the printed ticket.
 * Returns only what a patient in the waiting room needs. No patient name or phone.
 */
export async function trackTicket(ticketId: string) {
  if (!UUID.test(ticketId)) return null;

  const { data: ticket, error } = await db()
    .from('queue_tickets')
    .select('id, clinic_id, department_id, queue_code, status, priority, sequence_no, issued_on')
    .eq('id', ticketId)
    .maybeSingle();
  if (error) throw error;
  if (!ticket) return null;

  const [clinic, dept] = await Promise.all([
    db().from('clinics').select('name').eq('id', ticket.clinic_id).maybeSingle(),
    db().from('departments').select('name, name_fr, name_ar').eq('id', ticket.department_id).maybeSingle(),
  ]);

  let peopleAhead = 0;
  if (ticket.status === 'waiting') {
    const { count, error: countErr } = await db()
      .from('queue_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('department_id', ticket.department_id)
      .eq('issued_on', ticket.issued_on)
      .eq('status', 'waiting')
      .lt('sequence_no', ticket.sequence_no);
    if (countErr) throw countErr;
    peopleAhead = count ?? 0;
  }

  return {
    queueCode: ticket.queue_code as string,
    status: ticket.status as string,
    priority: ticket.priority as string,
    clinicName: clinic.data?.name ?? '',
    departmentName: dept.data?.name ?? '',
    departmentNameFr: dept.data?.name_fr ?? null,
    departmentNameAr: dept.data?.name_ar ?? null,
    peopleAhead,
    estimatedWaitMinutes: peopleAhead * AVG_CONSULT_MINUTES,
  };
}
