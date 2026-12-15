import { priorityRank, type Priority } from './priority';
import 'server-only';
import { db } from './supabase';
import { getClinicSettings } from './clinic-settings';
import type { ClinicSettings } from './settings';

export interface TvRow {
  id: string;
  queue_code: string;
  priority: Priority;
  status: string;
  department_id: string;
  doctor_id: string | null;
  estimated_wait_minutes: number | null;
  called_at: string | null;
  sequence_no: number;
}

/**
 * Anonymised snapshot for the lobby TV. Reads the masked view only, never raw patient rows,
 * and applies the clinic's display settings so hidden fields never leave the server.
 */
export async function tvSnapshot(clinicId: string) {
  const settings: ClinicSettings = await getClinicSettings(clinicId);
  const tv = settings.tv;

  const { data, error } = await db()
    .from('tv_queue')
    .select('id, queue_code, priority, status, department_id, doctor_id, estimated_wait_minutes, called_at, sequence_no')
    .eq('clinic_id', clinicId)
    .order('sequence_no', { ascending: true });
  if (error) throw error;
  const rows = (data ?? []) as TvRow[];

  const withoutHidden = (r: TvRow): TvRow => ({
    ...r,
    doctor_id: tv.showDoctor ? r.doctor_id : null,
    estimated_wait_minutes: tv.showEstWait ? r.estimated_wait_minutes : null,
    priority: tv.showUrgentBadge ? r.priority : 'normal',
  });

  const serving = rows
    .filter((r) => r.status === 'called' || r.status === 'in_consultation')
    .sort((a, b) => String(b.called_at ?? '').localeCompare(String(a.called_at ?? '')))
    .slice(0, 1 + tv.servingCards)
    .map(withoutHidden);

  // Next patients per department, most urgent first, then queue order.
  const waiting = rows
    .filter((r) => r.status === 'waiting')
    .sort((a, b) => (a.priority === b.priority ? a.sequence_no - b.sequence_no : priorityRank(b.priority) - priorityRank(a.priority)));
  const upNext: Record<string, TvRow[]> = {};
  for (const r of waiting) {
    const bucket = (upNext[r.department_id] ??= []);
    if (bucket.length < tv.upNextRows) bucket.push(withoutHidden(r));
  }

  const [{ data: doctors }, { data: departments }] = await Promise.all([
    db().from('doctors').select('id, full_name, room').eq('clinic_id', clinicId),
    db().from('departments').select('id, name, name_fr, name_ar').eq('clinic_id', clinicId),
  ]);

  const { data: clinic } = await db().from('clinics').select('name').eq('id', clinicId).single();

  return {
    clinic: { name: clinic?.name ?? '' },
    settings: tv,
    serving,
    upNext,
    doctors: (doctors ?? []).map((d) => ({
      id: d.id,
      full_name: tv.showDoctor ? d.full_name : '',
      room: tv.showRoom ? d.room : null,
    })),
    departments: (departments ?? []).map((d) => ({
      id: d.id,
      name: tv.showDepartment ? d.name : '',
      name_fr: tv.showDepartment ? d.name_fr : null,
      name_ar: tv.showDepartment ? d.name_ar : null,
    })),
    generatedAt: new Date().toISOString(),
  };
}
