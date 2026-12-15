'use client';

import { useEffect, useState } from 'react';
import { StaffSignIn } from './staff-sign-in';
import { readSession, staffFetch } from '@/lib/staff-session';
import { useI18n } from './i18n-provider';
import { localName } from '@/lib/localized';
import type { MessageKey } from '@/lib/i18n/messages';

interface Group { name: string; visits: number; expected_cents: number; collected_cents: number }
interface Visit {
  id: string; starts_at: string; date: string; patient_name: string; patient_phone: string;
  doctor: string; speciality: string | null; department: string; department_fr: string | null; department_ar: string | null;
  service: string; service_fr: string | null; service_ar: string | null; status: string; source: string;
  currency: string; price_cents: number; paid_cents: number; outstanding_cents: number;
}
interface Dashboard {
  currency: string;
  range: { from: string; to: string; timezone: string };
  totals: { visits: number; expected_cents: number; collected_cents: number; outstanding_cents: number; expenses_cents: number; net_cents: number };
  doctor_stats: { name: string; visits: number; completed: number; no_show: number; no_show_rate: number; collected_cents: number; expected_cents: number; hours: number }[];
  by_status: Record<string, number>;
  by_method: Record<string, number>;
  by_doctor: Group[];
  by_department: Group[];
  by_service: Group[];
  daily: Group[];
  visits: Visit[];
}

type RankBy = 'money' | 'hours' | 'visits' | 'noshow';

/** Orders doctors for the ranking table. Ties fall back to revenue, then hours worked. */
function rankedDoctors<T extends { collected_cents: number; hours: number; visits: number; no_show_rate: number }>(list: T[], by: RankBy): T[] {
  const cmp: Record<RankBy, (a: T, b: T) => number> = {
    money: (a, b) => b.collected_cents - a.collected_cents || b.hours - a.hours,
    hours: (a, b) => b.hours - a.hours || b.collected_cents - a.collected_cents,
    visits: (a, b) => b.visits - a.visits || b.collected_cents - a.collected_cents,
    noshow: (a, b) => a.no_show_rate - b.no_show_rate || b.visits - a.visits,
  };
  return [...list].sort(cmp[by]);
}

const METHOD_KEY: Record<string, MessageKey> = {
  cash: 'admin.method.cash', card: 'admin.method.card', transfer: 'admin.method.transfer', cheque: 'admin.method.cheque', other: 'admin.method.other',
};
const STATUS_KEY: Record<string, MessageKey> = {
  scheduled: 'admin.status.scheduled', checked_in: 'admin.status.checked_in', in_consultation: 'admin.status.in_consultation',
  completed: 'admin.status.completed', canceled: 'admin.status.canceled', no_show: 'admin.status.no_show',
};
const input = 'rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm';
const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';

function money(cents: number, currency: string) {
  return `${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

function isoDay(d: Date) {
  return d.toISOString().slice(0, 10);
}

/** Owners and admins: money, visits and breakdowns for a date range, with payments and a CSV download. */
export function AdminDashboard({ slug }: { slug: string }) {
  const { t, intlTag, locale } = useI18n();
  const methodLabel = (m: string) => (METHOD_KEY[m] ? t(METHOD_KEY[m]) : m);
  const statusLabel = (st: string) => (STATUS_KEY[st] ? t(STATUS_KEY[st]) : st);
  const today = new Date();
  const [checked, setChecked] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [from, setFrom] = useState(isoDay(new Date(today.getTime() - 29 * 864e5)));
  const [to, setTo] = useState(isoDay(today));
  const [data, setData] = useState<Dashboard | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [mode, setMode] = useState<'pay' | 'refund' | 'discount'>('pay');
  const [payAmount, setPayAmount] = useState('');
  const [rankBy, setRankBy] = useState<RankBy>('money');
  const [payMethod, setPayMethod] = useState('cash');
  const [payNote, setPayNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { setSignedIn(!!readSession()); setChecked(true); }, []);

  const load = async () => {
    setMsg(null);
    try {
      const r = await staffFetch(`/api/admin/dashboard?clinic=${encodeURIComponent(slug)}&from=${from}&to=${to}`, { cache: 'no-store' });
      if (r.status === 403) { setMsg({ kind: 'err', text: t('admin.dash.errForbidden') }); return; }
      const j = await r.json();
      if (!r.ok) { setMsg({ kind: 'err', text: j.message ?? t('admin.dash.errLoad') }); return; }
      setData(j as Dashboard);
    } catch (e) {
      if (e instanceof Error && e.message === 'signed_out') setSignedIn(false);
      else setMsg({ kind: 'err', text: t('admin.dash.errLoad') });
    }
  };

  useEffect(() => { if (signedIn) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [signedIn]);

  const save = async (visit: Visit) => {
    setBusy(true); setMsg(null);
    try {
      const r = mode === 'discount'
        ? await staffFetch('/api/discounts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clinic: slug, appointment_id: visit.id, amount: Number(payAmount) }),
          })
        : await staffFetch('/api/payments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              clinic: slug, appointment_id: visit.id, amount: Number(payAmount), method: payMethod,
              kind: mode === 'refund' ? 'refund' : 'payment', note: payNote,
            }),
          });
      const j = await r.json().catch(() => ({}));
      const fallback = mode === 'refund' ? t('admin.dash.errRefund') : mode === 'discount' ? t('admin.dash.errDiscount') : t('admin.dash.errPay');
      if (!r.ok) { setMsg({ kind: 'err', text: j.message ?? fallback }); return; }
      const vars = { name: visit.patient_name };
      const done = mode === 'refund' ? t('admin.dash.doneRefund', vars)
        : mode === 'discount' ? t('admin.dash.doneDiscount', vars)
        : t('admin.dash.donePay', vars);
      setMsg({ kind: 'ok', text: done });
      setPaying(null);
      await load();
    } catch {
      setMsg({ kind: 'err', text: t('admin.dash.errConn') });
    } finally {
      setBusy(false);
    }
  };

  const openForm = (v: Visit, next: 'pay' | 'refund' | 'discount') => {
    setPaying(v.id); setMode(next); setPayNote(''); setPayMethod('cash');
    setPayAmount(next === 'refund' ? String(v.paid_cents / 100) : next === 'pay' ? String(v.outstanding_cents / 100) : '');
  };

  const downloadXlsx = async () => {
    setMsg(null);
    try {
      const r = await staffFetch(`/api/admin/dashboard?clinic=${encodeURIComponent(slug)}&from=${from}&to=${to}&format=xlsx`, { cache: 'no-store' });
      if (!r.ok) { setMsg({ kind: 'err', text: t('admin.dash.errXlsx') }); return; }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');
      a.href = url; a.download = `clinic-${from}-to-${to}.xlsx`; a.click();
      URL.revokeObjectURL(url);
    } catch {
      setMsg({ kind: 'err', text: t('admin.dash.errXlsx') });
    }
  };

  const downloadCsv = async () => {
    setMsg(null);
    try {
      const r = await staffFetch(`/api/admin/dashboard?clinic=${encodeURIComponent(slug)}&from=${from}&to=${to}&format=csv`, { cache: 'no-store' });
      if (!r.ok) { setMsg({ kind: 'err', text: t('admin.dash.errCsv') }); return; }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');
      a.href = url; a.download = `visits-${from}-to-${to}.csv`; a.click();
      URL.revokeObjectURL(url);
    } catch {
      setMsg({ kind: 'err', text: t('admin.dash.errCsv') });
    }
  };

  if (!checked) return null;
  if (!signedIn) return <StaffSignIn title={t('admin.dash.signin')} onSignedIn={() => setSignedIn(true)} />;

  const cur = data?.currency ?? 'DZD';
  const tz = data?.range.timezone;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6 md:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-brand">{t('admin.dash.eyebrow')}</p>
          <h1 className="text-2xl font-semibold text-navy">{t('admin.dash.title')}</h1>
          <p className="mt-1 text-sm text-slate-500">{t('admin.dash.intro')}</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1 text-sm">{t('admin.exp.from')} <input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="space-y-1 text-sm">{t('admin.exp.to')} <input type="date" className={input} value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <button onClick={load} className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white">{t('admin.dash.show')}</button>
          <button onClick={downloadXlsx} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700">{t('admin.dash.xlsx')}</button>
          <button onClick={downloadCsv} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700">{t('admin.dash.csv')}</button>
        </div>
      </header>

      {msg && (
        <p role="status" className={`rounded-xl p-3 text-sm ${msg.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{msg.text}</p>
      )}

      {data && (
        <>
          <section className="grid gap-4 md:grid-cols-4">
            <Tile label={t('admin.dash.tVisits')} value={String(data.totals.visits)} />
            <Tile label={t('admin.dash.tExpected')} value={money(data.totals.expected_cents, cur)} />
            <Tile label={t('admin.dash.tCollected')} value={money(data.totals.collected_cents, cur)} tone="good" />
            <Tile label={t('admin.dash.tOutstanding')} value={money(data.totals.outstanding_cents, cur)} tone={data.totals.outstanding_cents > 0 ? 'warn' : undefined} />
            <Tile label={t('admin.dash.tExpenses')} value={money(data.totals.expenses_cents, cur)} />
            <Tile label={t('admin.dash.tNet')} value={money(data.totals.net_cents, cur)} tone={data.totals.net_cents < 0 ? 'warn' : 'good'} />
          </section>

          <section className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-navy">{t('admin.dash.docTitle')}</h2>
              <label className="flex items-center gap-2 text-sm text-slate-600">{t('admin.dash.sortBy')}
                <select className={input} value={rankBy} onChange={(e) => setRankBy(e.target.value as RankBy)}>
                  <option value="money">{t('admin.dash.rankMoney')}</option>
                  <option value="hours">{t('admin.dash.rankHours')}</option>
                  <option value="visits">{t('admin.dash.rankVisits')}</option>
                  <option value="noshow">{t('admin.dash.rankNoShow')}</option>
                </select>
              </label>
            </div>
            <table className="mt-3 w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-1">#</th><th className="py-1">{t('admin.dash.docDoctor')}</th><th className="text-right">{t('admin.dash.docVisits')}</th><th className="text-right">{t('admin.dash.docCompleted')}</th><th className="text-right">{t('admin.dash.docNoShows')}</th><th className="text-right">{t('admin.dash.docRate')}</th><th className="text-right">{t('admin.dash.colCollected')}</th><th className="text-right">{t('admin.dash.colHours')}</th>
                </tr>
              </thead>
              <tbody>
                {rankedDoctors(data.doctor_stats ?? [], rankBy).map((d, i) => (
                  <tr key={d.name} className="border-t border-slate-100">
                    <td className="py-1.5 tabular text-slate-500">{i + 1}</td><td className="py-1.5">{d.name}</td><td className="text-right tabular">{d.visits}</td><td className="text-right tabular">{d.completed}</td>
                    <td className="text-right tabular">{d.no_show}</td><td className="text-right tabular">{d.no_show_rate}%</td>
                    <td className="text-right tabular">{money(d.collected_cents, cur)}</td><td className="text-right tabular">{d.hours}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            <Breakdown title={t('admin.dash.byDoctor')} groups={data.by_doctor} cur={cur} />
            <Breakdown title={t('admin.dash.byDept')} groups={data.by_department} cur={cur} />
            <Breakdown title={t('admin.dash.byService')} groups={data.by_service} cur={cur} />
            <section className={card}>
              <h2 className="font-semibold text-navy">{t('admin.dash.methods')}</h2>
              <ul className="mt-3 space-y-2 text-sm">
                {Object.keys(METHOD_KEY).map((m) => (
                  <li key={m} className="flex justify-between"><span>{methodLabel(m)}</span><span>{money(data.by_method[m] ?? 0, cur)}</span></li>
                ))}
              </ul>
              <h3 className="mt-5 font-semibold text-navy">{t('admin.dash.byStatus')}</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {Object.entries(data.by_status).map(([s, n]) => (
                  <li key={s} className="flex justify-between"><span>{statusLabel(s)}</span><span>{n}</span></li>
                ))}
              </ul>
            </section>
          </div>

          <section className={card + ' overflow-x-auto'}>
            <h2 className="font-semibold text-navy">{t('admin.dash.visits')}</h2>
            <table className="mt-3 w-full min-w-[60rem] text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">{t('admin.dash.colDate')}</th><th className="pr-3">{t('admin.dash.colPatient')}</th><th className="pr-3">{t('admin.dash.colDoctor')}</th>
                  <th className="pr-3">{t('admin.dash.colService')}</th><th className="pr-3">{t('admin.dash.colStatus')}</th>
                  <th className="pr-3 text-right">{t('admin.dash.colPrice')}</th><th className="pr-3 text-right">{t('admin.dash.colPaid')}</th><th className="pr-3 text-right">{t('admin.dash.colDue')}</th><th />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.visits.map((v) => (
                  <tr key={v.id} className="align-top">
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {v.date}<br /><span className="text-xs text-slate-500">{new Date(v.starts_at).toLocaleTimeString(intlTag, { hour: '2-digit', minute: '2-digit', timeZone: tz })}</span>
                    </td>
                    <td className="pr-3">{v.patient_name}<br /><span className="text-xs text-slate-500">{v.patient_phone}</span></td>
                    <td className="pr-3">{v.doctor}{v.speciality ? <><br /><span className="text-xs text-slate-500">{v.speciality}</span></> : null}</td>
                    <td className="pr-3">{localName({ name: v.service, name_fr: v.service_fr, name_ar: v.service_ar }, locale)}<br /><span className="text-xs text-slate-500">{localName({ name: v.department, name_fr: v.department_fr, name_ar: v.department_ar }, locale)}</span></td>
                    <td className="pr-3">{statusLabel(v.status)}</td>
                    <td className="pr-3 text-right whitespace-nowrap">{money(v.price_cents, v.currency)}</td>
                    <td className="pr-3 text-right whitespace-nowrap">{money(v.paid_cents, v.currency)}</td>
                    <td className="pr-3 text-right whitespace-nowrap">{money(v.outstanding_cents, v.currency)}</td>
                    <td className="whitespace-nowrap">
                      {v.status !== 'canceled' && v.status !== 'no_show' && (
                        paying === v.id ? (
                          <span className="flex flex-wrap items-center gap-2">
                            <input className={input + ' w-24'} type="number" min={0} step="0.01" value={payAmount}
                              onChange={(e) => setPayAmount(e.target.value)} />
                            {mode !== 'discount' && (
                              <select className={input} value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                                {Object.keys(METHOD_KEY).map((m) => <option key={m} value={m}>{methodLabel(m)}</option>)}
                              </select>
                            )}
                            {mode === 'refund' && (
                              <input className={input + ' w-44'} placeholder={t('admin.dash.reason')} maxLength={200} value={payNote}
                                onChange={(e) => setPayNote(e.target.value)} />
                            )}
                            <button className="rounded-lg bg-brand px-2.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                              disabled={busy || !(Number(payAmount) > 0) || (mode === 'refund' && !payNote.trim())}
                              onClick={() => save(v)}>{t('admin.dash.save')}</button>
                            <button className="text-xs text-slate-500" onClick={() => setPaying(null)}>{t('admin.dash.cancel')}</button>
                          </span>
                        ) : (
                          <span className="flex flex-wrap gap-1.5">
                            {v.outstanding_cents > 0 && (
                              <button className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700"
                                onClick={() => openForm(v, 'pay')}>{t('admin.dash.pay')}</button>
                            )}
                            {v.paid_cents > 0 && (
                              <button className="rounded-lg border border-rose-300 px-2.5 py-1.5 text-xs text-rose-700"
                                onClick={() => openForm(v, 'refund')}>{t('admin.dash.refund')}</button>
                            )}
                            <button className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700"
                              onClick={() => openForm(v, 'discount')}>{t('admin.dash.discount')}</button>
                          </span>
                        )
                      )}
                    </td>
                  </tr>
                ))}
                {data.visits.length === 0 && (
                  <tr><td colSpan={9} className="py-6 text-center text-slate-500">{t('admin.dash.noVisits')}</td></tr>
                )}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'warn' }) {
  const color = tone === 'good' ? 'text-emerald-700' : tone === 'warn' ? 'text-amber-700' : 'text-navy';
  return (
    <div className={card}>
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-2 text-xl font-semibold ${color}`}>{value}</p>
    </div>
  );
}

function Breakdown({ title, groups, cur }: { title: string; groups: Group[]; cur: string }) {
  const { t, locale } = useI18n();
  return (
    <section className={card}>
      <h2 className="font-semibold text-navy">{title}</h2>
      <table className="mt-3 w-full text-sm">
        <thead className="text-xs uppercase text-slate-500">
          <tr><th className="py-1 text-left">{t('admin.dash.colName')}</th><th className="text-right">{t('admin.dash.visits')}</th><th className="text-right">{t('admin.dash.colExpected')}</th><th className="text-right">{t('admin.dash.colCollected')}</th></tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {groups.map((g) => (
            <tr key={g.name}>
              <td className="py-1.5">{localName(g, locale)}</td>
              <td className="text-right">{g.visits}</td>
              <td className="text-right whitespace-nowrap">{money(g.expected_cents, cur)}</td>
              <td className="text-right whitespace-nowrap">{money(g.collected_cents, cur)}</td>
            </tr>
          ))}
          {groups.length === 0 && <tr><td colSpan={4} className="py-3 text-slate-500">{t('admin.dash.noData')}</td></tr>}
        </tbody>
      </table>
    </section>
  );
}
