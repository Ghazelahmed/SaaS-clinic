'use client';

import type { Priority } from '@/lib/priority';
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, PhoneCall, UserX } from 'lucide-react';
import LocaleSwitcher from './locale-switcher';
import { useI18n } from './i18n-provider';
import { StaffSignIn } from './staff-sign-in';
import { readSession, staffFetch } from '@/lib/staff-session';

interface Ticket {
  id: string;
  queue_code: string;
  patient_name: string;
  priority: Priority;
  status: string;
  doctor_id: string | null;
}

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await staffFetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json.message ?? `HTTP ${r.status}`);
  return json as T;
}

/**
 * Doctor's focused view: the active patient on top, "Call Next Patient" and today's queue.
 * Visit-history drawer and follow-up booking are not built yet.
 */
export default function DoctorWorkspace({ slug, doctorId }: { slug: string; doctorId: string }) {
  const { t, dir } = useI18n();
  const [signedIn, setSignedIn] = useState(false);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [doctorName, setDoctorName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setSignedIn(!!readSession());
  }, []);

  const refresh = useCallback(async () => {
    if (!signedIn) return;
    try {
      const data = await call<{ tickets: Ticket[] }>(`/api/queue?clinic=${slug}`);
      setTickets(data.tickets.filter((x) => x.doctor_id === doctorId || x.doctor_id === null));
    } catch (e) {
      if (e instanceof Error && e.message === 'signed_out') { setSignedIn(false); return; }
      setMsg(e instanceof Error ? e.message : t('rec.requestFailed'));
    }
  }, [signedIn, slug, doctorId, t]);

  useEffect(() => {
    if (!signedIn) return;
    fetch(`/api/catalogue?clinic=${slug}`).then((r) => r.json()).then((c) => {
      setDoctorName(c.doctors?.find((d: { id: string }) => d.id === doctorId)?.full_name ?? '');
    });
    refresh();
    const id = setInterval(refresh, 5000);
    return () => clearInterval(id);
  }, [signedIn, slug, doctorId, refresh]);

  async function act(label: string, fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      setMsg(label);
      await refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : t('rec.requestFailed'));
    } finally {
      setBusy(false);
    }
  }

  if (!signedIn) {
    return <StaffSignIn title={t('doc.signin')} onSignedIn={() => setSignedIn(true)} />;
  }

  const active = tickets.find((x) => x.status === 'in_consultation' && x.doctor_id === doctorId)
    ?? tickets.find((x) => x.status === 'called' && x.doctor_id === doctorId);
  const waiting = tickets.filter((x) => x.status === 'waiting');

  return (
    <main dir={dir} className="mx-auto max-w-2xl space-y-5 p-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-brand">{t('doc.label')}</p>
          <h1 className="text-2xl font-semibold">{doctorName}</h1>
        </div>
        <LocaleSwitcher />
      </header>

      <section className="rounded-2xl bg-navy p-6 text-white shadow-lg">
        {active ? (
          <>
            <p className="text-sm text-teal-300">{t('doc.current')}</p>
            <p dir="ltr" className="tabular text-5xl font-bold">{active.queue_code}</p>
            <div className="mt-5 flex flex-wrap gap-2">
              {active.status === 'called' && (
                <button disabled={busy} onClick={() => act(t('doc.toast.started'), () => call(`/api/queue/${active.id}`, 'PATCH', { clinic: slug, action: 'start' }))} className="rounded-lg bg-brand px-4 py-2 font-medium">{t('doc.start')}</button>
              )}
              <button disabled={busy} onClick={() => act(t('doc.toast.completed'), () => call(`/api/queue/${active.id}`, 'PATCH', { clinic: slug, action: 'complete' }))} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-4 py-2 font-medium"><CheckCircle2 size={16} /> {t('doc.complete')}</button>
              <button disabled={busy} onClick={() => act(t('doc.toast.noShow'), () => call(`/api/queue/${active.id}`, 'PATCH', { clinic: slug, action: 'no_show' }))} className="inline-flex items-center gap-1 rounded-lg border border-white/30 px-4 py-2 text-white/80"><UserX size={16} /> {t('doc.noShow')}</button>
            </div>
          </>
        ) : (
          <p className="text-white/70">{t('doc.none')}</p>
        )}
      </section>

      <button
        disabled={busy || !!active}
        onClick={() => act(t('doc.toast.called'), async () => {
          const r = await call<{ ticket: Ticket | null }>('/api/queue/call-next', 'POST', { clinic: slug, doctorId });
          if (!r.ticket) throw new Error(t('doc.toast.nobody'));
        })}
        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-brand py-5 text-lg font-semibold text-white shadow-md disabled:opacity-40"
      >
        {busy ? <Loader2 className="animate-spin" /> : <PhoneCall />} {t('doc.callNext')}
      </button>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-semibold">{t('doc.waiting')} <span className="tabular text-slate-500">({waiting.length})</span></h2>
        <ul className="divide-y divide-slate-100">
          {waiting.map((x) => (
            <li key={x.id} className="flex items-center justify-between py-2 text-sm">
              <span><b dir="ltr" className="tabular">{x.queue_code}</b> {x.patient_name}</span>
              {x.priority === 'urgent' && <span className="rounded bg-urgent px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">{t('doc.urgent')}</span>}
              {x.priority === 'medium' && <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">{t('pri.medium')}</span>}
            </li>
          ))}
          {waiting.length === 0 && <li className="py-2 text-sm text-slate-400">{t('doc.noneWaiting')}</li>}
        </ul>
      </section>

      {msg && <p role="status" className="text-sm text-slate-600">{msg}</p>}
    </main>
  );
}
