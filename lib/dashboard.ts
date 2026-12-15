import 'server-only';
import { db } from './supabase';
import { zonedToUtc } from './time';

export interface VisitRow {
  id: string; starts_at: string; date: string; patient_name: string; patient_phone: string;
  doctor: string; speciality: string | null; department: string; department_fr: string | null; department_ar: string | null;
  service: string; service_fr: string | null; service_ar: string | null; status: string; source: string;
  currency: string; price_cents: number; paid_cents: number; outstanding_cents: number;
}

export interface Group { name: string; name_fr?: string | null; name_ar?: string | null; visits: number; expected_cents: number; collected_cents: number }

const NOT_BILLED = new Set(['canceled', 'no_show']);

function nextDay(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Money and visit summary for a date range in the clinic's timezone. Owners and admins only. */
export async function buildDashboard(clinic: { id: string; timezone: string }, from: string, to: string) {
  const start = zonedToUtc(from, '00:00', clinic.timezone).toISOString();
  const end = zonedToUtc(nextDay(to), '00:00', clinic.timezone).toISOString();

  const [{ data: visits, error }, { data: doctors }, { data: services }, { data: departments }] = await Promise.all([
    db().from('appointments')
      .select('id, doctor_id, service_id, status, source, starts_at, patient_name, patient_phone, discount_cents')
      .eq('clinic_id', clinic.id).gte('starts_at', start).lt('starts_at', end).order('starts_at'),
    db().from('doctors').select('id, full_name, speciality, department_id').eq('clinic_id', clinic.id),
    db().from('services').select('id, name, name_fr, name_ar, department_id, price_cents, currency, duration_minutes').eq('clinic_id', clinic.id),
    db().from('departments').select('id, name, name_fr, name_ar').eq('clinic_id', clinic.id),
  ]);
  if (error) throw error;

  const doctorById = new Map((doctors ?? []).map((d) => [d.id, d]));
  const serviceById = new Map((services ?? []).map((s) => [s.id, s]));
  const deptById = new Map((departments ?? []).map((d) => [d.id, d]));

  // Payments for these visits, in chunks so the request stays small.
  const ids = (visits ?? []).map((v) => v.id);
  const paidByVisit = new Map<string, number>();
  const methodTotals = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data: pays, error: payError } = await db()
      .from('payments').select('appointment_id, amount_cents, method')
      .in('appointment_id', ids.slice(i, i + 200));
    if (payError) throw payError;
    for (const p of pays ?? []) {
      paidByVisit.set(p.appointment_id, (paidByVisit.get(p.appointment_id) ?? 0) + p.amount_cents);
      methodTotals.set(p.method, (methodTotals.get(p.method) ?? 0) + p.amount_cents);
    }
  }

  const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: clinic.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const byStatus: Record<string, number> = {};
  const byDoctor = new Map<string, Group>();
  const byDept = new Map<string, Group>();
  const byService = new Map<string, Group>();
  const daily = new Map<string, Group>();
  const doctorWork = new Map<string, { collected: number; expected: number; minutes: number }>();
  const rows: VisitRow[] = [];
  let expected = 0, collected = 0, outstanding = 0;
  let currency = 'EUR';

  const bump = (map: Map<string, Group>, key: string, billed: boolean, price: number, paid: number, tr?: { name_fr?: string | null; name_ar?: string | null }) => {
    const g = map.get(key) ?? { name: key, name_fr: tr?.name_fr ?? null, name_ar: tr?.name_ar ?? null, visits: 0, expected_cents: 0, collected_cents: 0 };
    g.visits += 1;
    if (billed) g.expected_cents += price;
    g.collected_cents += paid;
    map.set(key, g);
  };

  for (const v of visits ?? []) {
    const doc = doctorById.get(v.doctor_id);
    const svc = serviceById.get(v.service_id);
    const dept = svc ? deptById.get(svc.department_id) : undefined;
    const deptName = dept?.name ?? '—';
    const billed = !NOT_BILLED.has(v.status);
    const price = Math.max(0, (svc?.price_cents ?? 0) - (v.discount_cents ?? 0));
    const paid = paidByVisit.get(v.id) ?? 0;
    const due = billed ? Math.max(0, price - paid) : 0;
    if (svc) currency = svc.currency;

    byStatus[v.status] = (byStatus[v.status] ?? 0) + 1;
    if (billed) { expected += price; outstanding += due; }
    collected += paid;
    bump(byDoctor, doc?.full_name ?? '—', billed, price, paid);
    {
      const key = doc?.full_name ?? '—';
      const w = doctorWork.get(key) ?? { collected: 0, expected: 0, minutes: 0 };
      w.collected += paid;
      if (billed) w.expected += price;
      // Worked time counts visits the doctor actually saw.
      if (v.status === 'completed') w.minutes += svc?.duration_minutes ?? 0;
      doctorWork.set(key, w);
    }
    bump(byDept, deptName, billed, price, paid, dept);
    bump(byService, svc?.name ?? '—', billed, price, paid, svc);
    bump(daily, dayFmt.format(new Date(v.starts_at)), billed, price, paid);

    rows.push({
      id: v.id,
      starts_at: v.starts_at,
      date: dayFmt.format(new Date(v.starts_at)),
      patient_name: v.patient_name,
      patient_phone: v.patient_phone,
      doctor: doc?.full_name ?? '—',
      speciality: doc?.speciality ?? null,
      department: deptName,
      department_fr: dept?.name_fr ?? null,
      department_ar: dept?.name_ar ?? null,
      service: svc?.name ?? '—',
      service_fr: svc?.name_fr ?? null,
      service_ar: svc?.name_ar ?? null,
      status: v.status,
      source: v.source,
      currency: svc?.currency ?? currency,
      price_cents: price,
      paid_cents: paid,
      outstanding_cents: due,
    });
  }

  const { data: expenseRows, error: expError } = await db()
    .from('expenses').select('expense_date, category, amount_cents, note')
    .eq('clinic_id', clinic.id).gte('expense_date', from).lte('expense_date', to).order('expense_date');
  if (expError) throw expError;
  const expensesCents = (expenseRows ?? []).reduce((sum, e) => sum + e.amount_cents, 0);

  // Per doctor: how many visits were kept, and how many patients did not come.
  const doctorStatsMap = new Map<string, { name: string; visits: number; completed: number; no_show: number }>();
  for (const r of rows) {
    const cur = doctorStatsMap.get(r.doctor) ?? { name: r.doctor, visits: 0, completed: 0, no_show: 0 };
    if (r.status !== 'canceled') cur.visits += 1;
    if (r.status === 'completed') cur.completed += 1;
    if (r.status === 'no_show') cur.no_show += 1;
    doctorStatsMap.set(r.doctor, cur);
  }
  const doctor_stats = [...doctorStatsMap.values()]
    .map((d) => {
      const work = doctorWork.get(d.name) ?? { collected: 0, expected: 0, minutes: 0 };
      return {
        ...d,
        no_show_rate: d.completed + d.no_show > 0 ? Math.round((d.no_show / (d.completed + d.no_show)) * 100) : 0,
        collected_cents: work.collected,
        expected_cents: work.expected,
        hours: Math.round((work.minutes / 60) * 10) / 10,
      };
    })
    .sort((a, b) => b.collected_cents - a.collected_cents || b.hours - a.hours || b.visits - a.visits);

  const sortGroups = (m: Map<string, Group>) => [...m.values()].sort((a, b) => b.expected_cents - a.expected_cents);
  return {
    doctor_stats,
    expenses: expenseRows ?? [],
    currency,
    range: { from, to, timezone: clinic.timezone },
    totals: {
      visits: rows.length, expected_cents: expected, collected_cents: collected, outstanding_cents: outstanding,
      expenses_cents: expensesCents, net_cents: collected - expensesCents,
    },
    by_status: byStatus,
    by_method: Object.fromEntries(methodTotals),
    by_doctor: sortGroups(byDoctor),
    by_department: sortGroups(byDept),
    by_service: sortGroups(byService),
    daily: [...daily.values()].sort((a, b) => a.name.localeCompare(b.name)),
    visits: rows,
  };
}

/** A CSV of the visit rows, with a BOM so Excel reads accents correctly. */
export function visitsCsv(rows: VisitRow[]) {
  const esc = (v: string | number | null) => {
    const s = v === null ? '' : String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['Date', 'Time', 'Patient', 'Phone', 'Doctor', 'Speciality', 'Department', 'Service', 'Status', 'Source', 'Currency', 'Price', 'Paid', 'Outstanding'];
  const lines = rows.map((r) => {
    const time = new Date(r.starts_at);
    return [
      r.date, time.toISOString().slice(11, 16), r.patient_name, r.patient_phone, r.doctor, r.speciality, r.department, r.service,
      r.status, r.source, r.currency, (r.price_cents / 100).toFixed(2), (r.paid_cents / 100).toFixed(2), (r.outstanding_cents / 100).toFixed(2),
    ].map(esc).join(',');
  });
  return '﻿' + [header.join(','), ...lines].join('\n');
}
