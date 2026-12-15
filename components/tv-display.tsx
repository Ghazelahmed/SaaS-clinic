'use client';

import type { Priority } from '@/lib/priority';
import { useEffect, useRef, useState } from 'react';
import LocaleSwitcher from './locale-switcher';
import { localName } from '@/lib/localized';
import { useI18n } from './i18n-provider';
import { DEFAULT_SETTINGS } from '@/lib/settings';

const DEFAULT_FOOTER = DEFAULT_SETTINGS.tv.footerText;

// Queue numbers only. Patient names never reach this screen.
interface TicketRow {
  id: string;
  queue_code: string;
  priority: Priority;
  status: string;
  department_id: string;
  doctor_id: string | null;
  estimated_wait_minutes: number | null;
  called_at: string | null;
}

interface Snapshot {
  clinic: { name: string };
  settings: { showEstWait: boolean; voiceDefault: boolean; footerText: string };
  serving: TicketRow[];
  upNext: Record<string, TicketRow[]>;
  doctors: { id: string; full_name: string; room: string | null }[];
  departments: { id: string; name: string; name_fr?: string | null; name_ar?: string | null }[];
}

const POLL_MS = 4000;

export default function TvDisplay({ slug }: { slug: string }) {
  const { t, intlTag, dir, locale } = useI18n();
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [voice, setVoice] = useState(true);
  const voiceSet = useRef(false);
  const lastAnnounced = useRef<string | null>(null);

  // Start with the clinic's voice default, unless someone has already toggled it here.
  useEffect(() => {
    if (data && !voiceSet.current) setVoice(data.settings.voiceDefault);
  }, [data]);

  useEffect(() => {
    let cancelled = false;
    async function tick() {
      try {
        const r = await fetch(`/api/tv?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' });
        if (!r.ok) throw new Error(String(r.status));
        const json = (await r.json()) as Snapshot;
        if (!cancelled) { setData(json); setError(null); }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'error');
      }
    }
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => { cancelled = true; clearInterval(id); };
  }, [slug]);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  // Announce each newly called number once, in the display's language.
  useEffect(() => {
    const top = data?.serving[0];
    if (!top || !voice || lastAnnounced.current === top.id) return;
    lastAnnounced.current = top.id;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const doctor = data?.doctors.find((d) => d.id === top.doctor_id);
    const room = doctor?.room ? t('tv.announceRoom', { room: doctor.room }) : '';
    const utterance = new SpeechSynthesisUtterance(t('tv.announce', { code: top.queue_code.replace('-', ' '), room }));
    utterance.lang = intlTag;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }, [data, voice, t, intlTag]);

  const top = data?.serving[0];
  const topDoctor = data?.doctors.find((d) => d.id === top?.doctor_id);
  const deptName = (id: string) => {
    const d = data?.departments.find((x) => x.id === id);
    return d ? localName(d, locale) : '';
  };
  const timeStr = now.toLocaleTimeString(intlTag, { hour: '2-digit', minute: '2-digit', second: '2-digit', numberingSystem: 'latn' } as Intl.DateTimeFormatOptions);

  return (
    <div dir={dir} className="flex min-h-screen flex-col bg-navy text-white">
      <header className="flex items-center justify-between border-b border-white/10 px-10 py-5">
        <div>
          <p className="text-sm uppercase tracking-[0.25em] text-teal-300">{t('tv.nowServing')}</p>
          <h1 className="text-3xl font-semibold">{data?.clinic.name ?? t('tv.clinic')}</h1>
        </div>
        <div className="flex items-center gap-6">
          <LocaleSwitcher tone="dark" />
          <button onClick={() => { voiceSet.current = true; setVoice((v) => !v); }}className="rounded-lg border border-white/20 px-3 py-1.5 text-sm text-white/80 hover:bg-white/10">
            {voice ? t('tv.voiceOn') : t('tv.voiceOff')}
          </button>
          <p className="tabular text-3xl font-light">{timeStr}</p>
        </div>
      </header>

      {error && <p className="px-10 py-4 text-amber-300">{t('tv.reconnecting')}</p>}

      <main className="grid flex-1 grid-cols-5 gap-8 p-10">
        <section className="col-span-3 flex flex-col justify-center">
          {top ? (
            <div key={top.id} className="animate-[fadeIn_0.6s_ease-out] rounded-3xl bg-gradient-to-br from-brand to-teal-900 p-12 shadow-2xl ring-1 ring-white/10">
              <p className="text-lg uppercase tracking-widest text-teal-100">{t('tv.proceed', { room: topDoctor?.room ?? t('tv.defaultRoom') })}</p>
              <p className="tabular mt-4 text-[10rem] font-bold leading-none" dir="ltr">{top.queue_code}</p>
              <p className="mt-6 text-xl text-teal-100">{topDoctor?.full_name ?? ''} · {deptName(top.department_id)}</p>
            </div>
          ) : (
            <div className="rounded-3xl border border-white/10 p-12 text-center text-2xl text-white/60">{t('tv.waitingNext')}</div>
          )}

          {data && data.serving.length > 1 && (
            <div className="mt-8 grid grid-cols-3 gap-4">
              {data.serving.slice(1).map((r) => (
                <div key={r.id} className="rounded-2xl bg-white/5 p-4 ring-1 ring-white/10">
                  <p className="tabular text-3xl font-semibold" dir="ltr">{r.queue_code}</p>
                  <p className="text-sm text-white/70">{deptName(r.department_id)}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="col-span-2 space-y-6">
          <h2 className="text-sm font-semibold uppercase tracking-[0.2em] text-white/60">{t('tv.upNext')}</h2>
          {data && Object.keys(data.upNext).length === 0 && <p className="text-white/50">{t('tv.noOneWaiting')}</p>}
          {data && Object.entries(data.upNext).map(([deptId, rows]) => (
            <div key={deptId} className="rounded-2xl bg-white/5 p-5 ring-1 ring-white/10">
              <p className="mb-3 text-lg font-semibold">{deptName(deptId)}</p>
              <table className="tabular w-full text-start text-base">
                <thead className="text-xs uppercase text-white/50">
                  <tr><th className="pb-2 text-start">{t('tv.queue')}</th>{data.settings.showEstWait && <th className="pb-2 text-end">{t('tv.estWait')}</th>}</tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-t border-white/10">
                      <td className="py-2 font-semibold" dir="ltr">
                        {r.queue_code}{r.priority === 'urgent' && <span className="ms-2 rounded bg-urgent px-1.5 py-0.5 text-[10px] uppercase">{t('tv.urgent')}</span>}{r.priority === 'medium' && <span className="ms-2 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] uppercase">{t('pri.medium')}</span>}
                      </td>
                      {data.settings.showEstWait && <td className="py-2 text-end">{t('booking.minutes', { n: r.estimated_wait_minutes ?? 0 })}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>
      </main>

      <footer className="border-t border-white/10 bg-black/20 px-10 py-3 text-sm text-white/70">
        {data?.settings.footerText && data.settings.footerText !== DEFAULT_FOOTER ? data.settings.footerText : t('tv.footer')}
      </footer>
    </div>
  );
}
