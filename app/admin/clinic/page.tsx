import AdminCatalogue from '@/components/admin-catalogue';

export const dynamic = 'force-dynamic';

/** Owners and admins manage doctors, services and working hours here. */
export default async function AdminClinicPage({ searchParams }: { searchParams: Promise<{ clinic?: string }> }) {
  const { clinic } = await searchParams;
  return <AdminCatalogue slug={clinic ?? 'atlas-polyclinic'} />;
}
