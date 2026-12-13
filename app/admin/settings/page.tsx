import AdminSettings from '@/components/admin-settings';
import { AdminShell } from '@/components/admin-shell';

export const dynamic = 'force-dynamic';

export default async function AdminSettingsPage({ searchParams }: { searchParams: Promise<{ clinic?: string }> }) {
  const { clinic } = await searchParams;
  const slug = clinic ?? 'atlas-polyclinic';
  return <AdminShell active="settings" slug={slug}><AdminSettings slug={slug} /></AdminShell>;
}
