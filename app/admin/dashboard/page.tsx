import AdminOverview from '@/components/admin-overview';
import { AdminShell } from '@/components/admin-shell';

export const dynamic = 'force-dynamic';

/** Today at a glance: doctors on duty, absences, visits, waiting list and money. */
export default async function AdminOverviewPage({ searchParams }: { searchParams: Promise<{ clinic?: string }> }) {
  const { clinic } = await searchParams;
  const slug = clinic ?? 'atlas-polyclinic';
  return <AdminShell active="overview" slug={slug}><AdminOverview slug={slug} /></AdminShell>;
}
