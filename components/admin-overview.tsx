'use client';

import { useCallback, useEffect, useState } from 'react';
import { staffFetch } from '@/lib/staff-session';

type State = 'working' | 'absent' | 'off' | 'inactive';
interface Doctor {
  id: string; name: string; speciality: string | null; department: string; room: string | null;
  state: State; absence_id: string | null; absence_reason: string | null; hours_today: string;
  capacity: number; booked: number; free: number; done: number; next_starts_at: string | null; next_patient: string | null;
}
interface Visit {
  id: string; starts_at: string; patient_name: string; doctor: string; service: string; status: string; source: string;
}
interface Overview {
  date: string; timezone: string; currency: string;
  kpis: {
    visits: number; by_status: Record<string, number>; doctors_total: number; doctors_working: number; doctors_absent: number;
    doctors_off: number; free_slots: number; waiting_list: number; collected_cents: number; expected_cents: number;
  };
  doctors: Doctor[];
  visits: Visit[];
}

const STATUS_LABEL: Record<string, string> = {
  scheduled: 'Scheduled', checked_in: 'Waiting', in_consultation: 'In consultation',
  completed: 'Done', canceled: 'Canceled', no_show: 'No-show',
};
const STATUS_TONE: Record<string, string> = {
  scheduled: 'bg-sky-50 text-sky-700', checked_in: 'bg-amber-50 text-amber-700', in_consultation: 'bg-violet-50 text-violet-700',
  completed: 'bg-emerald-50 text-emerald-700', canceled: 'bg-slate-100 text-slate-500', no_show: 'bg-rose-50 text-rose-700',
};
const STATE_TONE: Record<State, { label: string; cls: string; bar: string }> = {
  working: { label: 'Working', cls: 'bg-emerald-50 text-emerald-700', bar: 'bg-emerald-500' },
  absent: { label: 'Absent', cls: 'bg-rose-50 text-rose-700', bar: 'bg-rose-400' },
  off: { label: 'Day off', cls: 'bg-slate-100 text-slate-600', bar: 'bg-slate-300' },
  inactive: { label: 'Inactive', cls: 'bg-slate-100 text-slate-500', bar: 'bg-slate-300' },
};

const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';

function money(cents: number, currency: string) {
  return `${(cents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${currency}`;
}
function time(iso: string, tz: string) {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz });
}
function todayLabel(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/** Today at a glance: doctors on duty, absences, visits, waiting list and money. Refreshes every minute. */
export default function AdminOverview({ slug }: { slug: string }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [absentFor, setAbsentFor] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [untilDate, setUntilDate] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await staffFetch(`/api/admin/overview?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(j.message ?? 'Could not load today’s overview.'); return; }
      setData(j as Overview);
      setError(null);
    } catch {
      setError('Could not load today’s overview. Check your connection.');
    }
  }, [slug]);

  useEffect(() => {
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, [load]);

  async function markAbsent(doctor: Doctor) {
    if (!data) return;
    setBusy(true);
    try {
      const r = await staffFetch('/api/admin/absences', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, doctor_id: doctor.id, date: data.date, until: untilDate || data.date, reason }),
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); setError(j.message ?? 'Could not save the absence.'); return; }
      setAbsentFor(null); setReason(''); setUntilDate('');
      await load();
    } finally { setBusy(false); }
  }

  async function clearAbsence(doctor: Doctor) {
    if (!doctor.absence_id) return;
    setBusy(true);
    try {
      await staffFetch('/api/admin/absences', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, id: doctor.absence_id }),
      });
      await load();
    } finally { setBusy(false); }
  }

  if (!data) {
    return <div className="p-8 text-sm text-slate-500">{error ?? 'Loading today’s overview…'}</div>;
  }
  const k = data.kpis;
  const tz = data.timezone;

  return (
    <div className="space-y-6 p-6 md:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-brand">Today</p>
          <h1 className="text-2xl font-semibold text-navy">{todayLabel(data.date)}</h1>
          <p className="mt-1 text-sm text-slate-500">Live view. Refreshes every minute. Times are in clinic time ({tz}).</p>
        </div>
        <button onClick={load} disabled={busy} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">Refresh</button>
      </header>

      {error && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Doctors on duty" value={`${k.doctors_working}`} sub={`of ${k.doctors_total} · ${k.doctors_absent} absent · ${k.doctors_off} day off`} />
        <Kpi label="Visits today" value={`${k.visits}`} sub={`${k.by_status.completed ?? 0} done · ${k.by_status.scheduled ?? 0} to come`} />
        <Kpi label="Free slots" value={`${k.free_slots}`} sub="across doctors on duty" />
        <Kpi label="Waiting list" value={`${k.waiting_list}`} sub="patients waiting for a slot" />
        <Kpi label="Collected today" value={money(k.collected_cents, data.currency)} sub="payments recorded today" tone="good" />
        <Kpi label="Expected today" value={money(k.expected_cents, data.currency)} sub="price of today’s visits" />
        <Kpi label="No-shows" value={`${k.by_status.no_show ?? 0}`} sub={`${k.by_status.canceled ?? 0} canceled`} />
        <Kpi label="In the waiting room" value={`${k.by_status.checked_in ?? 0}`} sub={`${k.by_status.in_consultation ?? 0} in consultation`} />
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold text-navy">Doctors today</h2>
        {data.doctors.length === 0 && <p className="text-sm text-slate-500">No doctors yet. Add them in Clinic, staff &amp; catalogue.</p>}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.doctors.map((d) => {
            const tone = STATE_TONE[d.state];
            const pct = d.capacity > 0 ? Math.min(100, Math.round((d.booked / d.capacity) * 100)) : 0;
            return (
              <div key={d.id} className={card + ' flex flex-col gap-3'}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-navy">{d.name}</p>
                    <p className="truncate text-xs text-slate-500">{[d.speciality || d.department, d.room && `Room ${d.room}`].filter(Boolean).join(' · ')}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${tone.cls}`}>{tone.label}</span>
                </div>

                {d.state === 'absent' && (
                  <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    Absent today{d.absence_reason ? `: ${d.absence_reason}` : ''}
                  </p>
                )}

                {d.state !== 'absent' && d.state !== 'inactive' && (
                  <>
                    <div>
                      <div className="flex justify-between text-xs text-slate-500">
                        <span>{d.hours_today || 'No hours today'}</span>
                        <span>{d.booked}/{d.capacity} booked</span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div className={`h-full ${tone.bar}`} style={{ width: `${pct}%` }} />
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500">{d.free} free slot{d.free === 1 ? '' : 's'} · {d.done} done</p>
                    </div>
                    <p className="text-sm text-slate-700">
                      {d.next_starts_at && d.next_patient
                        ? <>Next: <span className="font-medium">{d.next_patient}</span> at {time(d.next_starts_at, tz)}</>
                        : <span className="text-slate-400">No upcoming patient</span>}
                    </p>
                  </>
                )}

                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                  {d.state === 'absent' ? (
                    <button disabled={busy} onClick={() => clearAbsence(d)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50">
                      Back on duty
                    </button>
                  ) : d.state === 'working' && (absentFor === d.id ? (
                    <span className="flex w-full flex-wrap items-center gap-2">
                      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)"
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                      <label className="flex items-center gap-1 text-xs text-slate-500">Until
                        <input type="date" value={untilDate} min={data?.date} onChange={(e) => setUntilDate(e.target.value)}
                          className="rounded-lg border border-slate-300 px-2 py-1 text-xs" />
                      </label>
                      <button disabled={busy} onClick={() => markAbsent(d)} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">Save</button>
                      <button onClick={() => { setAbsentFor(null); setReason(''); setUntilDate(''); }} className="text-xs text-slate-500">Cancel</button>
                    </span>
                  ) : (
                    <button onClick={() => setAbsentFor(d.id)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50">
                      Mark absent today
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className={card + ' overflow-x-auto'}>
        <h2 className="mb-3 text-lg font-semibold text-navy">Today’s visits</h2>
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="py-2 pr-3">Time</th><th className="pr-3">Patient</th><th className="pr-3">Doctor</th><th className="pr-3">Service</th><th className="pr-3">Source</th><th>Status</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.visits.map((v) => (
              <tr key={v.id}>
                <td className="py-2.5 pr-3 font-medium text-navy">{time(v.starts_at, tz)}</td>
                <td className="pr-3">{v.patient_name}</td>
                <td className="pr-3">{v.doctor}</td>
                <td className="pr-3">{v.service}</td>
                <td className="pr-3 text-slate-500">{v.source.replace('_', ' ')}</td>
                <td><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_TONE[v.status] ?? 'bg-slate-100 text-slate-600'}`}>{STATUS_LABEL[v.status] ?? v.status}</span></td>
              </tr>
            ))}
            {data.visits.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-slate-500">No visits booked for today.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'good' }) {
  return (
    <div className={card}>
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-2 text-2xl font-semibold ${tone === 'good' ? 'text-emerald-700' : 'text-navy'}`}>{value}</p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </div>
  );
}
