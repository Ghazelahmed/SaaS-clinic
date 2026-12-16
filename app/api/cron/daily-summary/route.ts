import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { handleError, noStore } from '@/lib/http';
import { sendDailySummaries, sendWeeklySummaries } from '@/lib/daily-summary';

export const dynamic = 'force-dynamic';

function authorized(header: string, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Called by the scheduler once a day. Protected by CRON_SECRET. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'cron_not_configured' }, { status: 503, headers: noStore });
  if (!authorized(req.headers.get('authorization') ?? '', secret)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: noStore });
  }
  try {
    const daily = await sendDailySummaries();
    const weekly = await sendWeeklySummaries();
    return NextResponse.json({ daily: daily.sent, weekly: weekly.sent }, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
