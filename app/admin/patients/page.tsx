import AdminPatients from '@/components/admin-patients';
import { AdminShell } from '@/components/admin-shell';

export const dynamic = 'force-dynamic';

/** Patient history, payments and balances. Owners and admins only. */
export default async function AdminPatientsPage({ searchParams }: { searchParams: Promise<{ clinic?: string }> }) {
  const { clinic } = await searchParams;
  const slug = clinic ?? 'atlas-polyclinic';
  return <AdminShell active="patients" slug={slug}><AdminPatients slug={slug} /></AdminShell>;
}
