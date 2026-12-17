import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { callerAt, requireStaff, MANAGERS } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { BackupError, buildBackup, restoreBackup } from '@/lib/backup';

export const dynamic = 'force-dynamic';

/** Download a full Excel backup of the clinic. Owners and admins only. */
export async function GET(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const clinic = await getClinicBySlug(new URL(req.url).searchParams.get('clinic') ?? '');
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    const caller = await callerAt(req, clinic.id);
    const { buffer, filename, rows } = await buildBackup(clinic.id);
    await logAudit(clinic.id, caller?.userId ?? null, 'backup.export', `Downloaded a backup (${rows} rows)`);
    return new Response(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        ...noStore,
      },
    });
  } catch (e) {
    if (e instanceof BackupError) return NextResponse.json({ error: e.message }, { status: 400, headers: noStore });
    return handleError(e);
  }
}

/** Restore a backup file into this clinic. Owners and admins only. Adds and updates rows; deletes nothing. */
export async function POST(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const clinic = await getClinicBySlug(new URL(req.url).searchParams.get('clinic') ?? '');
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    const caller = await callerAt(req, clinic.id);
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return NextResponse.json({ error: 'no_file' }, { status: 400, headers: noStore });
    const report = await restoreBackup(clinic.id, await file.arrayBuffer());
    const counts = Object.entries(report.tables).map(([t, n]) => `${t} ${n}`).join(', ') || 'nothing';
    await logAudit(clinic.id, caller?.userId ?? null, 'backup.restore', `Restored a backup: ${counts}`.slice(0, 300));
    return NextResponse.json({ ok: true, ...report }, { headers: noStore });
  } catch (e) {
    if (e instanceof BackupError) return NextResponse.json({ error: e.message }, { status: 400, headers: noStore });
    return handleError(e);
  }
}
