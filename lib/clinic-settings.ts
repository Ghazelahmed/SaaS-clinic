import 'server-only';
import { db } from './supabase';
import { applySettingsPatch, sanitizeSettings, type ClinicSettings } from './settings';

export async function getClinicSettings(clinicId: string): Promise<ClinicSettings> {
  const { data, error } = await db().from('clinics').select('settings').eq('id', clinicId).single();
  if (error) throw error;
  return sanitizeSettings(data?.settings);
}

export async function updateClinicSettings(clinicId: string, patch: unknown): Promise<ClinicSettings> {
  const current = await getClinicSettings(clinicId);
  const next = applySettingsPatch(current, patch);
  const { error } = await db().from('clinics').update({ settings: next }).eq('id', clinicId);
  if (error) throw error;
  return next;
}
