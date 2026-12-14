import { AdminActivity } from '@/components/admin-activity';
import { AdminShell } from '@/components/admin-shell';

export const dynamic = 'force-dynamic';

/** Who changed what in the admin. */
export default async function AdminActivityPage({ searchParams }: { searchParams: Promise<{ clinic?: string }> }) {
  const { clinic } = await searchParams;
  const slug = clinic ?? 'atlas-polyclinic';
  return <AdminShell active="activity" slug={slug}><AdminActivity slug={slug} /></AdminShell>;
}
