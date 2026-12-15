'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ban, Check, Loader2, LogOut, Printer, UserCheck, Users, X } from 'lucide-react';
import ThermalTicket, { type TicketPrint } from './thermal-ticket';
import LocaleSwitcher from './locale-switcher';
import { localName } from '@/lib/localized';
import { useI18n } from './i18n-provider';
import CashDrawer from './cash-drawer';
import MoveVisit from './move-visit';
import RecordPayment from './record-payment';
import { printTicketFrame } from '@/lib/print-ticket';
import { PRIORITIES, type Priority } from '@/lib/priority';
import type { MessageKey } from '@/lib/i18n/messages';
import { StaffSignIn } from './staff-sign-in';
import { readSession, signOut as endStaffSession, staffFetch } from '@/lib/staff-session';

interface Catalogue {
  clinic: { name: string; timezone: string };
  departments: { id: string; name: string; name_fr?: string | null; name_ar?: string | null; code: string }[];
  doctors: { id: string; department_id: string; full_name: string; room: string | null }[];
}

interface Appt {
  id: string;
  doctor_id: string;
  patient_name: string;
  patient_phone: string | null;
  patient_confirmed_at: string | null;
  modify_requested_at: string | null;
  status: 'scheduled' | 'checked_in' | 'in_consultation' | 'completed' | 'canceled' | 'no_show';
  starts_at: string;
  services: { name: string; name_fr?: string | null; name_ar?: string | null } | null;
}

interface QueueRow {
  id: string;
  queue_code: string;
  patient_name: string;
  priority: Priority;
  status: 'waiting' | 'called' | 'in_consultation' | 'completed' | 'no_show' | 'canceled';
  department_id: string;
  doctor_id: string | null;
  estimated_wait_minutes: number | null;
}

const STATUS_STYLE: Record<Appt['status'], string> = {
  scheduled: 'bg-slate-100 text-slate-700 ring-slate-300',
  checked_in: 'bg-amber-50 text-amber-800 ring-amber-300',
  in_consultation: 'bg-brand-soft text-brand ring-brand/40',
  completed: 'bg-emerald-50 text-emerald-700 ring-emerald-300',
  canceled: 'bg-rose-50 text-rose-700 ring-rose-300',
  no_show: 'bg-rose-50 text-rose-700 ring-rose-300',
};

class ApiError extends Error {
  constructor(public status: number) { super(`HTTP ${status}`); }
}

async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await staffFetch(path, {
    method: init?.method ?? 'GET',
    headers: init?.body ? { 'Content-Type': 'application/json' } : {},
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status);
  return json as T;
}

export default function ReceptionBoard({ slug }: { slug: string }) {
  const { t, intlTag, dir, locale } = useI18n();
  const [signedIn, setSignedIn] = useState(false);
  const [checked, setChecked] = useState(false);

  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [recSettings, setRecSettings] = useState<{ showPatientPhone: boolean; showEstWait: boolean }>({ showPatientPhone: true, showEstWait: true });
  const [printCfg, setPrintCfg] = useState<{ headerText: string; paperWidth: 58 | 80 }>({ headerText: '', paperWidth: 80 });
  const [appts, setAppts] = useState<Appt[]>([]);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [wName, setWName] = useState('');
  const [wId, setWId] = useState('');
  const [wAge, setWAge] = useState('');
  const [wDept, setWDept] = useState('');
  const [wDoctor, setWDoctor] = useState('');
  const [wPriority, setWPriority] = useState<Priority>('normal');
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState<TicketPrint | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [payingId, setPayingId] = useState<string | null>(null);

  useEffect(() => {
    setSignedIn(!!readSession());
    setChecked(true);
  }, []);

  const signOut = useCallback(() => {
    endStaffSession();
    setSignedIn(false);
  }, []);

  const refresh = useCallback(async () => {
    if (!signedIn) return;
    try {
      const [q, a] = await Promise.all([
        api<{ tickets: QueueRow[] }>(`/api/queue?clinic=${slug}`),
        api<{ appointments: Appt[] }>(`/api/appointments?clinic=${slug}`),
      ]);
      setQueue(q.tickets);
      setAppts(a.appointments);
      setError(null);
    } catch (e) {
      if (e instanceof Error && e.message === 'signed_out') {
        setError(t('rec.tokenRejected'));
        signOut();
        return;
      }
      setError(t('rec.requestFailed'));
    }
  }, [signedIn, slug, t, signOut]);

  useEffect(() => {
    if (!signedIn) return;
    fetch(`/api/catalogue?clinic=${slug}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c: Catalogue | null) => {
        // Only accept a real catalogue; an error body must never reach the render.
        if (!c || !Array.isArray(c.doctors) || !Array.isArray(c.departments) || !c.clinic) {
          setError(t('rec.requestFailed'));
          return;
        }
        setCatalogue(c);
        if (c.departments[0]) setWDept((d) => d || c.departments[0].id);
      })
      .catch(() => setError(t('rec.requestFailed')));
    api<{ settings?: { reception?: { showPatientPhone: boolean; showEstWait: boolean }; printing?: { headerText: string; paperWidth: 58 | 80 } } }>(`/api/admin/settings?clinic=${slug}`)
      .then((r) => {
        if (r.settings?.reception) setRecSettings(r.settings.reception);
        if (r.settings?.printing) setPrintCfg(r.settings.printing);
      })
      .catch(() => { /* keep defaults */ });
    refresh();
    const id = setInterval(refresh, 5000);
    return () => clearInterval(id);
  }, [signedIn, slug, refresh]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(id);
  }, [toast]);

  const doctorsForDept = useMemo(
    () => catalogue?.doctors.filter((d) => d.department_id === wDept) ?? [],
    [catalogue, wDept],
  );

  const doctorName = (id: string | null) => catalogue?.doctors.find((d) => d.id === id)?.full_name ?? '—';
  const deptName = (id: string) => {
    const d = catalogue?.departments.find((x) => x.id === id);
    return d ? localName(d, locale) : '';
  };
  const clock = (iso: string) => new Date(iso).toLocaleTimeString(intlTag, {
    hour: '2-digit', minute: '2-digit', timeZone: catalogue?.clinic.timezone, numberingSystem: 'latn',
  } as Intl.DateTimeFormatOptions);

  async function run(label: string, fn: () => Promise<unknown>) {
    if (!signedIn) return;
    setBusy(true);
    try {
      await fn();
      setToast(label);
      await refresh();
    } catch (e) {
      setToast(e instanceof Error && e.message === 'signed_out' ? t('rec.tokenRejected') : t('rec.requestFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function issueTicket(e: React.FormEvent) {
    e.preventDefault();
    if (!signedIn) return;
    setBusy(true);
    try {
      const { ticket } = await api<{ ticket: TicketPrint & { created_at: string } }>('/api/queue', {
        method: 'POST',
        body: { clinic: slug, departmentId: wDept, doctorId: wDoctor || null, patientName: wName, patientIdNumber: wId, patientAge: wAge, priority: wPriority },
      });
      setPrinting(ticket);
      setWName('');
      setWId('');
      setWAge('');
      setWPriority('normal');
      await refresh();
    } catch {
      setToast(t('rec.requestFailed'));
    } finally {
      setBusy(false);
    }
  }

  if (!checked) return null;

  if (!signedIn) {
    return <StaffSignIn title={t('rec.signin')} onSignedIn={() => setSignedIn(true)} />;
  }

  const byDoctor = (catalogue?.doctors ?? []).map((d) => ({
    doctor: d,
    rows: appts.filter((a) => a.doctor_id === d.id),
  }));

  return (
    <div dir={dir} className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/10 bg-navy/90 px-6 py-3 text-white backdrop-blur">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-teal-300">{t('rec.title')}</p>
          <h1 className="font-semibold">{catalogue?.clinic.name ?? '…'}</h1>
        </div>
        <div className="flex items-center gap-3 text-sm">
          {error && <span className="text-amber-300">{error}</span>}
          <LocaleSwitcher tone="dark" />
          <button onClick={signOut} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-white/70 hover:bg-white/10"><LogOut size={14} /> {t('rec.signout')}</button>
        </div>
      </header>

      <div className="grid flex-1 gap-6 p-6 lg:grid-cols-[1.85fr_1fr]">
        <section className="space-y-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">{t('rec.schedule')}</h2>
          {byDoctor.map(({ doctor, rows }) => (
            <div key={doctor.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{doctor.full_name}</p>
                  <p className="text-xs text-slate-500">{deptName(doctor.department_id)}{doctor.room ? ` · ${doctor.room}` : ''}</p>
                </div>
                <div className="flex gap-2">
                  {[15, 30].map((m) => (
                    <button
                      key={m}
                      disabled={busy}
                      onClick={() => run(t('rec.toast.delay', { doctor: doctor.full_name }), () =>
                        api(`/api/doctors/${doctor.id}/delay`, { method: 'POST', body: { clinic: slug, minutes: m } }))}
                      className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      {t('rec.delay', { m })}
                    </button>
                  ))}
                </div>
              </div>

              {rows.length === 0 && <p className="text-sm text-slate-400">{t('rec.noBookings')}</p>}
              <ul className="divide-y divide-slate-100">
                {rows.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-3 py-2.5">
                    <span className="tabular w-14 text-sm font-semibold text-slate-700">{clock(a.starts_at)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {a.patient_name}
                        {a.modify_requested_at && <span className="ms-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">{t('rec.changeRequested')}</span>}
                        {!a.modify_requested_at && a.patient_confirmed_at && <span className="ms-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">{t('rec.confirmed')}</span>}
                      </p>
                      <p className="truncate text-xs text-slate-500" dir="ltr">{a.services ? localName(a.services, locale) : '—'}{recSettings.showPatientPhone && ` · ${a.patient_phone}`}</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLE[a.status]}`}>
                      {t(`rec.status.${a.status}` as MessageKey)}
                    </span>
                    {a.status === 'scheduled' && (
                      <div className="flex gap-1.5">
                        <button disabled={busy} onClick={() => run(t('rec.toast.checkedIn'), () => api(`/api/appointments/${a.id}`, { method: 'PATCH', body: { clinic: slug, action: 'check_in' } }))}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50"><UserCheck size={13} /> {t('rec.checkIn')}</button>
                        <button disabled={busy} onClick={() => run(t('rec.toast.canceled'), () => api(`/api/appointments/${a.id}`, { method: 'PATCH', body: { clinic: slug, action: 'cancel' } }))}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-2.5 py-1 text-xs font-medium text-rose-700 disabled:opacity-50"><Ban size={13} /> {t('rec.cancel')}</button>
                        <button disabled={busy} onClick={() => setMovingId(movingId === a.id ? null : a.id)}
                          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 disabled:opacity-50">{t('rec.move')}</button>
                      </div>
                    )}
                    {a.status !== 'canceled' && a.status !== 'no_show' && (
                      <button disabled={busy} onClick={() => setPayingId(payingId === a.id ? null : a.id)}
                        className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 disabled:opacity-50">{t('rec.pay')}</button>
                    )}
                    {payingId === a.id && (
                      <div className="basis-full">
                        <RecordPayment slug={slug} appointmentId={a.id} onDone={() => { setPayingId(null); setToast(t('rec.payDone')); refresh(); }} />
                      </div>
                    )}
                    {movingId === a.id && (
                      <div className="basis-full">
                        <MoveVisit slug={slug} appointmentId={a.id} onMoved={() => { setMovingId(null); setToast(t('rec.moveDone')); refresh(); }} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <aside className="space-y-5">
          <form onSubmit={issueTicket} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="flex items-center gap-2 font-semibold"><Users size={16} className="text-brand" /> {t('rec.walkin')}</h2>
            <input required placeholder={t('rec.patientName')} value={wName} onChange={(e) => setWName(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <input required placeholder="ID number" maxLength={20} value={wId} onChange={(e) => setWId(e.target.value.toUpperCase())} className="tabular rounded-lg border border-slate-200 px-3 py-2 text-sm" />
              <input required type="number" min={0} max={120} placeholder="Age" value={wAge} onChange={(e) => setWAge(e.target.value)} className="tabular rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={wDept} onChange={(e) => { setWDept(e.target.value); setWDoctor(''); }} className="rounded-lg border border-slate-200 px-2 py-2 text-sm">
                {catalogue?.departments.map((d) => <option key={d.id} value={d.id}>{localName(d, locale)}</option>)}
              </select>
              <select value={wDoctor} onChange={(e) => setWDoctor(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-2 text-sm">
                <option value="">{t('rec.anyDoctor')}</option>
                {doctorsForDept.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm">
              {PRIORITIES.map((p) => (
                <button type="button" key={p} onClick={() => setWPriority(p)}
                  className={`rounded-lg border px-3 py-2 font-medium ${wPriority === p ? (p === 'urgent' ? 'border-urgent bg-rose-50 text-urgent' : p === 'medium' ? 'border-amber-500 bg-amber-50 text-amber-700' : 'border-brand bg-brand-soft text-brand') : 'border-slate-200 text-slate-600'}`}>
                  {t(p === 'urgent' ? 'rec.urgent' : p === 'medium' ? 'rec.medium' : 'rec.normal')}
                </button>
              ))}
            </div>
            <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand py-2.5 font-semibold text-white disabled:opacity-50">
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />} {t('rec.issue')}
            </button>
          </form>

          <CashDrawer slug={slug} />

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="mb-3 font-semibold">{t('rec.liveQueue')} <span className="tabular text-sm font-normal text-slate-500">({queue.length})</span></h2>
            {queue.length === 0 && <p className="text-sm text-slate-400">{t('rec.queueEmpty')}</p>}
            <ul className="space-y-2">
              {queue.map((x) => (
                <li key={x.id} className={`rounded-xl border p-3 ${x.status === 'called' ? 'border-brand bg-brand-soft' : 'border-slate-200'}`}>
                  <div className="flex items-center justify-between">
                    <p dir="ltr" className="tabular text-lg font-bold">{x.queue_code}
                      {x.priority === 'urgent' && <span className="ms-2 rounded bg-urgent px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase text-white">{t('rec.urgentTag')}</span>}
                      {x.priority === 'medium' && <span className="ms-2 rounded bg-amber-500 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase text-white">{t('pri.medium')}</span>}
                    </p>
                    {recSettings.showEstWait && <span className="tabular text-xs text-slate-500">{t('rec.min', { n: x.estimated_wait_minutes ?? 0 })}</span>}
                  </div>
                  <p className="text-sm">{x.patient_name} <span className="text-slate-500">· {doctorName(x.doctor_id)}</span></p>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                    <button disabled={busy || x.status !== 'waiting'} onClick={() => run(t('rec.toast.called', { code: x.queue_code }), () => api(`/api/queue/${x.id}`, { method: 'PATCH', body: { clinic: slug, action: 'call' } }))} className="rounded-md bg-slate-900 px-2 py-1 text-white disabled:opacity-40">{t('rec.call')}</button>
                    <button disabled={busy} onClick={() => run(t('rec.toast.arrived'), () => api(`/api/queue/${x.id}`, { method: 'PATCH', body: { clinic: slug, action: 'arrive' } }))} className="rounded-md border border-slate-300 px-2 py-1 disabled:opacity-40">{t('rec.arrived')}</button>
                    <button disabled={busy} onClick={() => run(t('rec.toast.completed'), () => api(`/api/queue/${x.id}`, { method: 'PATCH', body: { clinic: slug, action: 'complete' } }))} className="rounded-md border border-emerald-300 px-2 py-1 text-emerald-700 disabled:opacity-40"><Check className="inline" size={12} /> {t('rec.complete')}</button>
                    <button disabled={busy} onClick={() => run(t('rec.toast.noShow'), () => api(`/api/queue/${x.id}`, { method: 'PATCH', body: { clinic: slug, action: 'no_show' } }))} className="rounded-md border border-rose-300 px-2 py-1 text-rose-700 disabled:opacity-40">{t('rec.noShow')}</button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {printing && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] overflow-auto rounded-2xl bg-white p-5 shadow-2xl">
            <div className="no-print mb-3 flex items-center justify-between gap-6">
              <p className="font-semibold">{t('rec.ticketReady')}</p>
              <button onClick={() => setPrinting(null)} aria-label={t('booking.close')} className="rounded p-1 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
            </div>
            <ThermalTicket ticket={printing} printing={printCfg} trackingBase={typeof window !== 'undefined' ? window.location.origin : ''} />
            <div className="no-print mt-4 flex gap-2">
              <button onClick={() => printTicketFrame()} className="flex-1 rounded-lg bg-brand py-2 font-semibold text-white">{t('rec.print')}</button>
              <button onClick={() => setPrinting(null)} className="rounded-lg border border-slate-200 px-4 py-2">{t('rec.done')}</button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-navy px-4 py-2.5 text-sm text-white shadow-lg">{toast}</div>
      )}
    </div>
  );
}
