'use client';

import { useEffect, useState } from 'react';
import { localName } from '@/lib/localized';
import { useI18n } from './i18n-provider';
import LocaleSwitcher from './locale-switcher';
import type { MessageKey } from '@/lib/i18n/messages';

interface Track {
  queueCode: string;
  status: string;
  priority: string;
  clinicName: string;
  departmentName: string;
  departmentNameFr?: string | null;
  departmentNameAr?: string | null;
  peopleAhead: number;
  estimatedWaitMinutes: number;
}

/** Live view for one ticket. Refreshes every 10 seconds. Shows the queue number only, never a name. */
export default function TrackView({ ticketId }: { ticketId: string }) {
  const { t, dir, locale } = useI18n();
  const [data, setData] = useState<Track | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading');

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const r = await fetch(`/api/track/${ticketId}`, { cache: 'no-store' });
        if (!alive) return;
        if (r.status === 404) { setState('missing'); return; }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        setData((await r.json()) as Track);
        setState('ok');
      } catch {
        if (alive) setState('error');
      }
    }
    load();
    const id = setInterval(load, 10_000);
    return () => { alive = false; clearInterval(id); };
  }, [ticketId]);

  return (
    <main dir={dir} className="mx-auto flex min-h-screen max-w-md flex-col gap-5 p-6">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-brand">{data?.clinicName ?? '…'}</p>
          <h1 className="text-lg font-semibold">{t('track.title')}</h1>
        </div>
        <LocaleSwitcher />
      </header>

      {state === 'missing' && <p className="rounded-xl bg-rose-50 p-4 text-rose-700">{t('track.notFound')}</p>}
      {state === 'error' && <p className="rounded-xl bg-amber-50 p-4 text-amber-800">{t('track.error')}</p>}

      {data && (
        <section className="rounded-2xl bg-navy p-6 text-center text-white shadow-lg">
          <p className="text-sm text-slate-300">{localName({ name: data.departmentName, name_fr: data.departmentNameFr, name_ar: data.departmentNameAr }, locale)}</p>
          <p className="mt-2 text-xs uppercase tracking-wider text-teal-300">{t('track.number')}</p>
          <p dir="ltr" className="tabular mt-1 text-6xl font-black">{data.queueCode}</p>
          {data.priority === 'medium' && (
            <span className="mt-3 inline-block rounded bg-amber-500 px-2 py-0.5 text-xs font-semibold uppercase">{t('pri.medium')}</span>
          )}
          {data.priority === 'urgent' && (
            <span className="mt-3 inline-block rounded bg-urgent px-2 py-0.5 text-xs font-semibold uppercase">{t('ticket.urgent')}</span>
          )}
          <p className="mt-5 text-lg font-medium">{t(`track.status.${data.status}` as MessageKey)}</p>
        </section>
      )}

      {data && data.status === 'waiting' && (
        <section className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-center shadow-sm">
            <p className="tabular text-3xl font-bold">{data.peopleAhead}</p>
            <p className="mt-1 text-xs text-slate-500">{t('track.ahead')}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-center shadow-sm">
            <p className="tabular text-3xl font-bold">{t('track.min', { n: data.estimatedWaitMinutes })}</p>
            <p className="mt-1 text-xs text-slate-500">{t('track.wait')}</p>
          </div>
        </section>
      )}

      <p className="text-center text-xs text-slate-400">{t('track.updated')}</p>
    </main>
  );
}
