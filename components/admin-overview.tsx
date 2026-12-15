'use client';

import { useCallback, useEffect, useState } from 'react';
import { staffFetch } from '@/lib/staff-session';
import { useI18n } from './i18n-provider';
import { localName } from '@/lib/localized';
import type { MessageKey } from '@/lib/i18n/messages';

type State = 'working' | 'absent' | 'off' | 'inactive';
interface Doctor {
  id: string; name: string; speciality: string | null; department: string; department_fr: string | null; department_ar: string | null; room: string | null;
  state: State; absence_id: string | null; absence_reason: string | null; hours_today: string;
  capacity: number; booked: number; free: number; done: number; next_starts_at: string | null; next_patient: string | null;
}
interface Visit {
  id: string; starts_at: string; patient_name: string; doctor: string; service: string; service_fr: string | null; service_ar: string | null; status: string; source: string;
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

const STATUS_KEY: Record<string, MessageKey> = {
  scheduled: 'admin.status.scheduled', checked_in: 'admin.ov.stWaiting', in_consultation: 'admin.status.in_consultation',
  completed: 'admin.status.completed', canceled: 'admin.status.canceled', no_show: 'admin.status.no_show',
};
const STATE_KEY: Record<State, MessageKey> = {
  working: 'admin.ov.working', absent: 'admin.ov.absent', off: 'admin.ov.off', inactive: 'admin.ov.inactive',
};
const STATUS_TONE: Record<string, string> = {
  scheduled: 'bg-sky-50 text-sky-700', checked_in: 'bg-amber-50 text-amber-700', in_consultation: 'bg-violet-50 text-violet-700',
  completed: 'bg-emerald-50 text-emerald-700', canceled: 'bg-slate-100 text-slate-500', no_show: 'bg-rose-50 text-rose-700',
};
const STATE_TONE: Record<State, { cls: string; bar: string }> = {
  working: { cls: 'bg-emerald-50 text-emerald-700', bar: 'bg-emerald-500' },
  absent: { cls: 'bg-rose-50 text-rose-700', bar: 'bg-rose-400' },
  off: { cls: 'bg-slate-100 text-slate-600', bar: 'bg-slate-300' },
  inactive: { cls: 'bg-slate-100 text-slate-500', bar: 'bg-slate-300' },
};

const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';

function money(cents: number, currency: string) {
  return `${(cents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${currency}`;
}
function time(iso: string, tz: string, intlTag: string) {
  return new Date(iso).toLocaleTimeString(intlTag, { hour: '2-digit', minute: '2-digit', timeZone: tz });
}
function todayLabel(date: string, intlTag: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(intlTag, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/** Today at a glance: doctors on duty, absences, visits, waiting list and money. Refreshes every minute. */
export default function AdminOverview({ slug }: { slug: string }) {
  const { t, intlTag, locale } = useI18n();
  const statusLabel = (st: string) => (STATUS_KEY[st] ? t(STATUS_KEY[st]) : st);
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
      if (!r.ok) { setError(j.message ?? t('admin.ov.errLoad')); return; }
      setData(j as Overview);
      setError(null);
    } catch {
      setError(t('admin.ov.errConn'));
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
      if (!r.ok) { const j = await r.json().catch(() => ({})); setError(j.message ?? t('admin.ov.errAbsence')); return; }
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
    return <div className="p-8 text-sm text-slate-500">{error ?? t('admin.ov.loading')}</div>;
  }
  const k = data.kpis;
  const tz = data.timezone;

  return (
    <div className="space-y-6 p-6 md:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-brand">{t('admin.ov.eyebrow')}</p>
          <h1 className="text-2xl font-semibold text-navy">{todayLabel(data.date, intlTag)}</h1>
          <p className="mt-1 text-sm text-slate-500">{t('admin.ov.live', { tz })}</p>
        </div>
        <button onClick={load} disabled={busy} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">{t('admin.ov.refresh')}</button>
      </header>

      {error && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label={t('admin.ov.kDoctors')} value={`${k.doctors_working}`} sub={t('admin.ov.kDoctorsSub', { total: k.doctors_total, absent: k.doctors_absent, off: k.doctors_off })} />
        <Kpi label={t('admin.ov.kVisits')} value={`${k.visits}`} sub={t('admin.ov.kVisitsSub', { done: k.by_status.completed ?? 0, toCome: k.by_status.scheduled ?? 0 })} />
        <Kpi label={t('admin.ov.kFree')} value={`${k.free_slots}`} sub={t('admin.ov.kFreeSub')} />
        <Kpi label={t('admin.ov.kWait')} value={`${k.waiting_list}`} sub={t('admin.ov.kWaitSub')} />
        <Kpi label={t('admin.ov.kCollected')} value={money(k.collected_cents, data.currency)} sub={t('admin.ov.kCollectedSub')} tone="good" />
        <Kpi label={t('admin.ov.kExpected')} value={money(k.expected_cents, data.currency)} sub={t('admin.ov.kExpectedSub')} />
        <Kpi label={t('admin.ov.kNoShows')} value={`${k.by_status.no_show ?? 0}`} sub={t('admin.ov.kNoShowsSub', { n: k.by_status.canceled ?? 0 })} />
        <Kpi label={t('admin.ov.kWaiting')} value={`${k.by_status.checked_in ?? 0}`} sub={t('admin.ov.kWaitingSub', { n: k.by_status.in_consultation ?? 0 })} />
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold text-navy">{t('admin.ov.docsTitle')}</h2>
        {data.doctors.length === 0 && <p className="text-sm text-slate-500">{t('admin.ov.docsEmpty')}</p>}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.doctors.map((d) => {
            const tone = STATE_TONE[d.state];
            const pct = d.capacity > 0 ? Math.min(100, Math.round((d.booked / d.capacity) * 100)) : 0;
            return (
              <div key={d.id} className={card + ' flex flex-col gap-3'}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-navy">{d.name}</p>
                    <p className="truncate text-xs text-slate-500">{[d.speciality || localName({ name: d.department, name_fr: d.department_fr, name_ar: d.department_ar }, locale), d.room && `${t('admin.ov.room')} ${d.room}`].filter(Boolean).join(' · ')}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${tone.cls}`}>{t(STATE_KEY[d.state])}</span>
                </div>

                {d.state === 'absent' && (
                  <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {d.absence_reason ? t('admin.ov.absentReason', { reason: d.absence_reason }) : t('admin.ov.absentToday')}
                  </p>
                )}

                {d.state !== 'absent' && d.state !== 'inactive' && (
                  <>
                    <div>
                      <div className="flex justify-between text-xs text-slate-500">
                        <span>{d.hours_today || t('admin.ov.noHours')}</span>
                        <span>{t('admin.ov.booked', { booked: d.booked, capacity: d.capacity })}</span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div className={`h-full ${tone.bar}`} style={{ width: `${pct}%` }} />
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500">{t(d.free === 1 ? 'admin.ov.freeOne' : 'admin.ov.freeMany', { n: d.free, done: d.done })}</p>
                    </div>
                    <p className="text-sm text-slate-700">
                      {d.next_starts_at && d.next_patient
                        ? <>{t('admin.ov.next', { name: d.next_patient, time: time(d.next_starts_at, tz, intlTag) })}</>
                        : <span className="text-slate-400">{t('admin.ov.noUpcoming')}</span>}
                    </p>
                  </>
                )}

                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                  {d.state === 'absent' ? (
                    <button disabled={busy} onClick={() => clearAbsence(d)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50">
                      {t('admin.ov.backOnDuty')}
                    </button>
                  ) : d.state === 'working' && (absentFor === d.id ? (
                    <span className="flex w-full flex-wrap items-center gap-2">
                      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('admin.ov.reasonPh')}
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                      <label className="flex items-center gap-1 text-xs text-slate-500">{t('admin.ov.until')}
                        <input type="date" value={untilDate} min={data?.date} onChange={(e) => setUntilDate(e.target.value)}
                          className="rounded-lg border border-slate-300 px-2 py-1 text-xs" />
                      </label>
                      <button disabled={busy} onClick={() => markAbsent(d)} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">{t('admin.dash.save')}</button>
                      <button onClick={() => { setAbsentFor(null); setReason(''); setUntilDate(''); }} className="text-xs text-slate-500">{t('admin.dash.cancel')}</button>
                    </span>
                  ) : (
                    <button onClick={() => setAbsentFor(d.id)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50">
                      {t('admin.ov.markAbsent')}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className={card + ' overflow-x-auto'}>
        <h2 className="mb-3 text-lg font-semibold text-navy">{t('admin.ov.visitsTitle')}</h2>
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="py-2 pr-3">{t('admin.ov.thTime')}</th><th className="pr-3">{t('admin.dash.colPatient')}</th><th className="pr-3">{t('admin.dash.colDoctor')}</th><th className="pr-3">{t('admin.dash.colService')}</th><th className="pr-3">{t('admin.ov.thSource')}</th><th>{t('admin.dash.colStatus')}</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.visits.map((v) => (
              <tr key={v.id}>
                <td className="py-2.5 pr-3 font-medium text-navy">{time(v.starts_at, tz, intlTag)}</td>
                <td className="pr-3">{v.patient_name}</td>
                <td className="pr-3">{v.doctor}</td>
                <td className="pr-3">{localName({ name: v.service, name_fr: v.service_fr, name_ar: v.service_ar }, locale)}</td>
                <td className="pr-3 text-slate-500">{v.source.replace('_', ' ')}</td>
                <td><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_TONE[v.status] ?? 'bg-slate-100 text-slate-600'}`}>{statusLabel(v.status)}</span></td>
              </tr>
            ))}
            {data.visits.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-slate-500">{t('admin.ov.noVisits')}</td></tr>}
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
