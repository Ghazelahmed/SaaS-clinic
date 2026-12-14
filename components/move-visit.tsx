'use client';

import { useEffect, useState } from 'react';
import { staffFetch } from '@/lib/staff-session';
import { useI18n } from './i18n-provider';

/** Reception picks a new free time for a scheduled visit. The patient is told by message. */
export default function MoveVisit({ slug, appointmentId, onMoved }: { slug: string; appointmentId: string; onMoved: () => void }) {
  const { t, intlTag } = useI18n();
  const [slots, setSlots] = useState<string[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const call = (body: Record<string, unknown>) =>
    staffFetch(`/api/appointments/${appointmentId}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clinic: slug, ...body }),
    });

  useEffect(() => {
    call({ action: 'slots' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { setErr(j.message ?? 'Could not load the free times.'); return; }
        setSlots(j.slots ?? []);
      })
      .catch(() => setErr('Could not load the free times.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, appointmentId]);

  async function move(startsAt: string) {
    setBusy(true); setErr(null);
    try {
      const r = await call({ action: 'move', startsAt });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.message ?? 'That time is no longer free.'); return; }
      onMoved();
    } finally { setBusy(false); }
  }

  const timeOnly = (iso: string) =>
    new Intl.DateTimeFormat(intlTag, { timeStyle: 'short', numberingSystem: 'latn' } as Intl.DateTimeFormatOptions).format(new Date(iso));

  return (
    <div className="mt-2 rounded-xl bg-slate-50 p-3">
      <p className="mb-2 text-xs text-slate-500">{t('rec.movePick')}</p>
      {slots === null && !err && <p className="text-sm text-slate-400">…</p>}
      {slots !== null && slots.length === 0 && <p className="text-sm text-slate-500">{t('rec.moveNone')}</p>}
      {slots !== null && slots.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {slots.map((s) => (
            <button key={s} disabled={busy} onClick={() => move(s)} className="tabular rounded-lg border border-brand px-3 py-1.5 text-sm text-brand disabled:opacity-50">
              {timeOnly(s)}
            </button>
          ))}
        </div>
      )}
      {err && <p className="mt-2 text-xs text-rose-700">{err}</p>}
    </div>
  );
}
