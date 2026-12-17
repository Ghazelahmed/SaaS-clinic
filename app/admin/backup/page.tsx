import AdminBackup from '@/components/admin-backup';
import { AdminShell } from '@/components/admin-shell';

export const dynamic = 'force-dynamic';

/** Full backup download and restore. Owners and admins only. */
export default async function AdminBackupPage({ searchParams }: { searchParams: Promise<{ clinic?: string }> }) {
  const { clinic } = await searchParams;
  const slug = clinic ?? 'atlas-polyclinic';
  return <AdminShell active="backup" slug={slug}><AdminBackup slug={slug} /></AdminShell>;
}
