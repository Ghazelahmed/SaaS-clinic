'use client';

import { useEffect, useState } from 'react';
import { StaffSignIn } from './staff-sign-in';
import { readSession, staffFetch } from '@/lib/staff-session';

interface Group { name: string; visits: number; expected_cents: number; collected_cents: number }
interface Visit {
  id: string; starts_at: string; date: string; patient_name: string; patient_phone: string;
  doctor: string; speciality: string | null; department: string; service: string; status: string; source: string;
  currency: string; price_cents: number; paid_cents: number; outstanding_cents: number;
}
interface Dashboard {
  currency: string;
  range: { from: string; to: string; timezone: string };
  totals: { visits: number; expected_cents: number; collected_cents: number; outstanding_cents: number; expenses_cents: number; net_cents: number };
  doctor_stats: { name: string; visits: number; completed: number; no_show: number; no_show_rate: number }[];
  by_status: Record<string, number>;
  by_method: Record<string, number>;
  by_doctor: Group[];
  by_department: Group[];
  by_service: Group[];
  daily: Group[];
  visits: Visit[];
}

const METHOD_LABEL: Record<string, string> = { cash: 'Cash', card: 'Card', transfer: 'Bank transfer', cheque: 'Cheque', other: 'Other' };
const STATUS_LABEL: Record<string, string> = {
  scheduled: 'Scheduled', checked_in: 'Checked in', in_consultation: 'In consultation',
  completed: 'Completed', canceled: 'Canceled', no_show: 'No-show',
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
  const today = new Date();
  const [checked, setChecked] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [from, setFrom] = useState(isoDay(new Date(today.getTime() - 29 * 864e5)));
  const [to, setTo] = useState(isoDay(today));
  const [data, setData] = useState<Dashboard | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [busy, setBusy] = useState(false);

  useEffect(() => { setSignedIn(!!readSession()); setChecked(true); }, []);

  const load = async () => {
    setMsg(null);
    try {
      const r = await staffFetch(`/api/admin/dashboard?clinic=${encodeURIComponent(slug)}&from=${from}&to=${to}`, { cache: 'no-store' });
      if (r.status === 403) { setMsg({ kind: 'err', text: 'This account is not an owner or admin of this clinic.' }); return; }
      const j = await r.json();
      if (!r.ok) { setMsg({ kind: 'err', text: j.message ?? 'Could not load the dashboard.' }); return; }
      setData(j as Dashboard);
    } catch (e) {
      if (e instanceof Error && e.message === 'signed_out') setSignedIn(false);
      else setMsg({ kind: 'err', text: 'Could not load the dashboard.' });
    }
  };

  useEffect(() => { if (signedIn) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [signedIn]);

  const pay = async (visit: Visit) => {
    setBusy(true); setMsg(null);
    try {
      const r = await staffFetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, appointment_id: visit.id, amount: Number(payAmount), method: payMethod }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ kind: 'err', text: j.message ?? 'Could not record the payment.' }); return; }
      setMsg({ kind: 'ok', text: `Payment recorded for ${visit.patient_name}.` });
      setPaying(null);
      await load();
    } catch {
      setMsg({ kind: 'err', text: 'Could not record the payment. Check your connection.' });
    } finally {
      setBusy(false);
    }
  };

  const downloadXlsx = async () => {
    setMsg(null);
    try {
      const r = await staffFetch(`/api/admin/dashboard?clinic=${encodeURIComponent(slug)}&from=${from}&to=${to}&format=xlsx`, { cache: 'no-store' });
      if (!r.ok) { setMsg({ kind: 'err', text: 'Could not download the Excel file.' }); return; }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');
      a.href = url; a.download = `clinic-${from}-to-${to}.xlsx`; a.click();
      URL.revokeObjectURL(url);
    } catch {
      setMsg({ kind: 'err', text: 'Could not download the Excel file.' });
    }
  };

  const downloadCsv = async () => {
    setMsg(null);
    try {
      const r = await staffFetch(`/api/admin/dashboard?clinic=${encodeURIComponent(slug)}&from=${from}&to=${to}&format=csv`, { cache: 'no-store' });
      if (!r.ok) { setMsg({ kind: 'err', text: 'Could not download the file.' }); return; }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');
      a.href = url; a.download = `visits-${from}-to-${to}.csv`; a.click();
      URL.revokeObjectURL(url);
    } catch {
      setMsg({ kind: 'err', text: 'Could not download the file.' });
    }
  };

  if (!checked) return null;
  if (!signedIn) return <StaffSignIn title="Admin sign-in" onSignedIn={() => setSignedIn(true)} />;

  const cur = data?.currency ?? 'DZD';
  const tz = data?.range.timezone;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6 md:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-brand">Admin</p>
          <h1 className="text-2xl font-semibold text-navy">Visits and payments</h1>
          <p className="mt-1 text-sm text-slate-500">Visits, money and payments for the chosen dates.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1 text-sm">From <input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="space-y-1 text-sm">To <input type="date" className={input} value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <button onClick={load} className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white">Show</button>
          <button onClick={downloadXlsx} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700">Download Excel</button>
          <button onClick={downloadCsv} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700">Download CSV</button>
        </div>
      </header>

      {msg && (
        <p role="status" className={`rounded-xl p-3 text-sm ${msg.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{msg.text}</p>
      )}

      {data && (
        <>
          <section className="grid gap-4 md:grid-cols-4">
            <Tile label="Visits" value={String(data.totals.visits)} />
            <Tile label="Expected (not canceled)" value={money(data.totals.expected_cents, cur)} />
            <Tile label="Collected" value={money(data.totals.collected_cents, cur)} tone="good" />
            <Tile label="Outstanding" value={money(data.totals.outstanding_cents, cur)} tone={data.totals.outstanding_cents > 0 ? 'warn' : undefined} />
            <Tile label="Expenses" value={money(data.totals.expenses_cents, cur)} />
            <Tile label="Net (collected minus expenses)" value={money(data.totals.net_cents, cur)} tone={data.totals.net_cents < 0 ? 'warn' : 'good'} />
          </section>

          <section className={card}>
            <h2 className="font-semibold text-navy">Doctors: visits and no-shows</h2>
            <table className="mt-3 w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-1">Doctor</th><th className="text-right">Visits</th><th className="text-right">Completed</th><th className="text-right">No-shows</th><th className="text-right">No-show rate</th>
                </tr>
              </thead>
              <tbody>
                {(data.doctor_stats ?? []).map((d) => (
                  <tr key={d.name} className="border-t border-slate-100">
                    <td className="py-1.5">{d.name}</td><td className="text-right tabular">{d.visits}</td><td className="text-right tabular">{d.completed}</td>
                    <td className="text-right tabular">{d.no_show}</td><td className="text-right tabular">{d.no_show_rate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            <Breakdown title="By doctor" groups={data.by_doctor} cur={cur} />
            <Breakdown title="By department" groups={data.by_department} cur={cur} />
            <Breakdown title="By service" groups={data.by_service} cur={cur} />
            <section className={card}>
              <h2 className="font-semibold text-navy">Payments by method</h2>
              <ul className="mt-3 space-y-2 text-sm">
                {Object.keys(METHOD_LABEL).map((m) => (
                  <li key={m} className="flex justify-between"><span>{METHOD_LABEL[m]}</span><span>{money(data.by_method[m] ?? 0, cur)}</span></li>
                ))}
              </ul>
              <h3 className="mt-5 font-semibold text-navy">Visits by status</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {Object.entries(data.by_status).map(([s, n]) => (
                  <li key={s} className="flex justify-between"><span>{STATUS_LABEL[s] ?? s}</span><span>{n}</span></li>
                ))}
              </ul>
            </section>
          </div>

          <section className={card + ' overflow-x-auto'}>
            <h2 className="font-semibold text-navy">Visits</h2>
            <table className="mt-3 w-full min-w-[60rem] text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Date</th><th className="pr-3">Patient</th><th className="pr-3">Doctor</th>
                  <th className="pr-3">Service</th><th className="pr-3">Status</th>
                  <th className="pr-3 text-right">Price</th><th className="pr-3 text-right">Paid</th><th className="pr-3 text-right">Due</th><th />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.visits.map((v) => (
                  <tr key={v.id} className="align-top">
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {v.date}<br /><span className="text-xs text-slate-500">{new Date(v.starts_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz })}</span>
                    </td>
                    <td className="pr-3">{v.patient_name}<br /><span className="text-xs text-slate-500">{v.patient_phone}</span></td>
                    <td className="pr-3">{v.doctor}{v.speciality ? <><br /><span className="text-xs text-slate-500">{v.speciality}</span></> : null}</td>
                    <td className="pr-3">{v.service}<br /><span className="text-xs text-slate-500">{v.department}</span></td>
                    <td className="pr-3">{STATUS_LABEL[v.status] ?? v.status}</td>
                    <td className="pr-3 text-right whitespace-nowrap">{money(v.price_cents, v.currency)}</td>
                    <td className="pr-3 text-right whitespace-nowrap">{money(v.paid_cents, v.currency)}</td>
                    <td className="pr-3 text-right whitespace-nowrap">{money(v.outstanding_cents, v.currency)}</td>
                    <td className="whitespace-nowrap">
                      {v.outstanding_cents > 0 && v.status !== 'canceled' && v.status !== 'no_show' && (
                        paying === v.id ? (
                          <span className="flex items-center gap-2">
                            <input className={input + ' w-24'} type="number" min={0} step="0.01" value={payAmount}
                              onChange={(e) => setPayAmount(e.target.value)} />
                            <select className={input} value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                              {Object.keys(METHOD_LABEL).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
                            </select>
                            <button className="rounded-lg bg-brand px-2.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                              disabled={busy || !(Number(payAmount) > 0)} onClick={() => pay(v)}>Save</button>
                            <button className="text-xs text-slate-500" onClick={() => setPaying(null)}>Cancel</button>
                          </span>
                        ) : (
                          <button className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700"
                            onClick={() => { setPaying(v.id); setPayAmount(String(v.outstanding_cents / 100)); setPayMethod('cash'); }}>
                            Record payment
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
                {data.visits.length === 0 && (
                  <tr><td colSpan={9} className="py-6 text-center text-slate-500">No visits in this range.</td></tr>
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
  return (
    <section className={card}>
      <h2 className="font-semibold text-navy">{title}</h2>
      <table className="mt-3 w-full text-sm">
        <thead className="text-xs uppercase text-slate-500">
          <tr><th className="py-1 text-left">Name</th><th className="text-right">Visits</th><th className="text-right">Expected</th><th className="text-right">Collected</th></tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {groups.map((g) => (
            <tr key={g.name}>
              <td className="py-1.5">{g.name}</td>
              <td className="text-right">{g.visits}</td>
              <td className="text-right whitespace-nowrap">{money(g.expected_cents, cur)}</td>
              <td className="text-right whitespace-nowrap">{money(g.collected_cents, cur)}</td>
            </tr>
          ))}
          {groups.length === 0 && <tr><td colSpan={4} className="py-3 text-slate-500">No data.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}
