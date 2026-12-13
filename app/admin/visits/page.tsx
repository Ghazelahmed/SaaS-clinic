import { AdminDashboard } from '@/components/admin-dashboard';
import { AdminShell } from '@/components/admin-shell';

export const dynamic = 'force-dynamic';

/** Visits, payments and money over a date range, with CSV download. */
export default async function AdminVisitsPage({ searchParams }: { searchParams: Promise<{ clinic?: string }> }) {
  const { clinic } = await searchParams;
  const slug = clinic ?? 'atlas-polyclinic';
  return <AdminShell active="visits" slug={slug}><AdminDashboard slug={slug} /></AdminShell>;
}
