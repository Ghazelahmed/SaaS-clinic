import 'server-only';
import { db } from './supabase';
import { buildDashboard } from './dashboard';
import { dispatch } from './notify';
import { addDays, todayIn, weekdayOf } from './time';

const money = (cents: number, currency: string) =>
  `${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;

interface ClinicRow { id: string; name: string; timezone: string; currency: string }

/** Sends one summary email to every owner of the clinic who has an email address. */
async function emailOwners(c: ClinicRow, template: string, title: string, from: string, to: string): Promise<number> {
  const d = await buildDashboard({ id: c.id, timezone: c.timezone }, from, to);
  const { data: owners, error: ownersError } = await db()
    .from('staff_members').select('user_id').eq('clinic_id', c.id).eq('role', 'owner').not('user_id', 'is', null);
  if (ownersError) throw ownersError;
  if (!owners?.length) return 0;

  const cur = c.currency;
  const doctors = d.doctor_stats.map((x) => `  ${x.name}: ${x.visits} visits, ${x.no_show} no-show${x.no_show === 1 ? '' : 's'}`);
  const text = [
    title,
    '',
    `Visits: ${d.totals.visits} (completed ${d.by_status.completed ?? 0}, no-shows ${d.by_status.no_show ?? 0}, canceled ${d.by_status.canceled ?? 0})`,
    `Collected: ${money(d.totals.collected_cents, cur)}`,
    `Expenses: ${money(d.totals.expenses_cents, cur)}`,
    `Net: ${money(d.totals.net_cents, cur)}`,
    `Still to pay: ${money(d.totals.outstanding_cents, cur)}`,
    ...(doctors.length ? ['', 'By doctor:', ...doctors] : []),
  ].join('\n');

  let sent = 0;
  for (const o of owners) {
    const { data: u } = await db().auth.admin.getUserById(o.user_id as string);
    const email = u.user?.email;
    if (!email) continue;
    await dispatch({ clinicId: c.id, template, email, text });
    sent++;
  }
  return sent;
}

/**
 * Emails every owner a short summary of the clinic's day: visits, no-shows, money in and out,
 * and the doctors' no-show counts. Runs once a day from the scheduler (see vercel.json).
 */
export async function sendDailySummaries(now = new Date()): Promise<{ sent: number }> {
  const { data: clinics, error } = await db().from('clinics').select('id, name, timezone, currency');
  if (error) throw error;

  let sent = 0;
  for (const c of (clinics ?? []) as ClinicRow[]) {
    const today = todayIn(c.timezone, now);
    sent += await emailOwners(c, 'daily_summary', `Daily summary for ${c.name}, ${today}`, today, today);
  }
  return { sent };
}

/**
 * Emails every owner the previous seven days, on Mondays only (clinic's own timezone).
 * Runs from the same daily scheduler call, so no extra cron job is needed.
 */
export async function sendWeeklySummaries(now = new Date()): Promise<{ sent: number }> {
  const { data: clinics, error } = await db().from('clinics').select('id, name, timezone, currency');
  if (error) throw error;

  let sent = 0;
  for (const c of (clinics ?? []) as ClinicRow[]) {
    const today = todayIn(c.timezone, now);
    if (weekdayOf(today) !== 1) continue; // 1 = Monday
    const from = addDays(today, -7);
    const to = addDays(today, -1);
    sent += await emailOwners(c, 'weekly_summary', `Weekly summary for ${c.name}, ${from} to ${to}`, from, to);
  }
  return { sent };
}
