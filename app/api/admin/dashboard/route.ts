import { NextResponse } from 'next/server';
import { getClinicBySlug } from '@/lib/supabase';
import { handleError, noStore } from '@/lib/http';
import { requireStaff, MANAGERS } from '@/lib/auth';
import { buildDashboard, visitsCsv } from '@/lib/dashboard';
import { dashboardXlsx } from '@/lib/export-xlsx';
import { isValidDateString, todayIn } from '@/lib/time';

export const dynamic = 'force-dynamic';

/** Owners and admins: totals, breakdowns and the visit list for a date range. Add format=csv for a download. */
export async function GET(req: Request) {
  const denied = await requireStaff(req, MANAGERS);
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const clinic = await getClinicBySlug(url.searchParams.get('clinic') ?? '');
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });

    const today = todayIn(clinic.timezone);
    const to = url.searchParams.get('to') ?? today;
    const from = url.searchParams.get('from') ?? new Date(Date.parse(`${today}T00:00:00Z`) - 29 * 864e5).toISOString().slice(0, 10);
    if (!isValidDateString(from) || !isValidDateString(to) || from > to) {
      return NextResponse.json({ error: 'invalid', message: 'Choose a valid from and to date' }, { status: 400, headers: noStore });
    }
    const days = (Date.parse(to) - Date.parse(from)) / 864e5;
    if (days > 366) return NextResponse.json({ error: 'invalid', message: 'Choose a range of one year or less' }, { status: 400, headers: noStore });

    const data = await buildDashboard(clinic, from, to);
    if (url.searchParams.get('format') === 'csv') {
      return new NextResponse(visitsCsv(data.visits), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="visits-${from}-to-${to}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    if (url.searchParams.get('format') === 'xlsx') {
      const file = await dashboardXlsx(data);
      return new NextResponse(new Uint8Array(file), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="clinic-${from}-to-${to}.xlsx"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    return NextResponse.json(data, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
