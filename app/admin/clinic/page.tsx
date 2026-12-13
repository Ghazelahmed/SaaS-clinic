import { AdminClinic } from '@/components/admin-clinic';

export const dynamic = 'force-dynamic';

/** Owners and admins manage the clinic profile, staff logins, doctors, services and working hours here. */
export default async function AdminClinicPage({ searchParams }: { searchParams: Promise<{ clinic?: string }> }) {
  const { clinic } = await searchParams;
  return <AdminClinic slug={clinic ?? 'atlas-polyclinic'} />;
}
