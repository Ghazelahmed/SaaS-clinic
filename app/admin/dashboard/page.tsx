import { AdminDashboard } from '@/components/admin-dashboard';

export const dynamic = 'force-dynamic';

/** Owners and admins: visits, money, payments and CSV export. */
export default async function AdminDashboardPage({ searchParams }: { searchParams: Promise<{ clinic?: string }> }) {
  const { clinic } = await searchParams;
  return <AdminDashboard slug={clinic ?? 'atlas-polyclinic'} />;
}
