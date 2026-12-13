import { AdminClinic } from '@/components/admin-clinic';
import { AdminShell } from '@/components/admin-shell';

export const dynamic = 'force-dynamic';

/** Clinic profile, staff accounts, departments, doctors and services. */
export default async function AdminClinicPage({ searchParams }: { searchParams: Promise<{ clinic?: string }> }) {
  const { clinic } = await searchParams;
  const slug = clinic ?? 'atlas-polyclinic';
  return <AdminShell active="clinic" slug={slug}><AdminClinic slug={slug} /></AdminShell>;
}
