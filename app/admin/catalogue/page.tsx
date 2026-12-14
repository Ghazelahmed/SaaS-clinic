import AdminCatalogue from '@/components/admin-catalogue';
import { AdminShell } from '@/components/admin-shell';

export const dynamic = 'force-dynamic';

/** Departments, doctors, services and working hours. */
export default async function AdminCataloguePage({ searchParams }: { searchParams: Promise<{ clinic?: string }> }) {
  const { clinic } = await searchParams;
  const slug = clinic ?? 'atlas-polyclinic';
  return <AdminShell active="catalogue" slug={slug}><AdminCatalogue slug={slug} /></AdminShell>;
}
