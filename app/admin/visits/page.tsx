import { AdminDashboard } from '@/components/admin-dashboard';
import { AdminExpenses } from '@/components/admin-expenses';
import { AdminShell } from '@/components/admin-shell';

export const dynamic = 'force-dynamic';

/** Visits, payments, expenses and money over a date range, with CSV and Excel download. */
export default async function AdminVisitsPage({ searchParams }: { searchParams: Promise<{ clinic?: string }> }) {
  const { clinic } = await searchParams;
  const slug = clinic ?? 'atlas-polyclinic';
  return (
    <AdminShell active="visits" slug={slug}>
      <AdminDashboard slug={slug} />
      <div className="mx-auto max-w-5xl px-6 pb-10 md:px-8"><AdminExpenses slug={slug} /></div>
    </AdminShell>
  );
}
