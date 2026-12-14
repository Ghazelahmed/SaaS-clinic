'use client';

import { useCallback, useEffect, useState } from 'react';
import { readSession, staffFetch } from '@/lib/staff-session';
import { useI18n } from './i18n-provider';

interface Drawer {
  day: string;
  currency: string;
  expected_cents: number;
  by_method: Record<string, number>;
  closes: { id: string; counted_cents: number; expected_cents: number; difference_cents: number; created_at: string }[];
}

const money = (cents: number, currency: string) =>
  `${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;

/** The signed-in person's cash today, counted and closed at the end of their shift. */
export default function CashDrawer({ slug }: { slug: string }) {
  const { t } = useI18n();
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!readSession()) return;
    const r = await staffFetch(`/api/payments/cash?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' }).catch(() => null);
    if (r?.ok) setDrawer(await r.json());
  }, [slug]);

  useEffect(() => {
    load();
    const id = setInterval(load, 30_000);
    return () => clearInterval(id);
  }, [load]);

  async function close(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const r = await staffFetch('/api/payments/cash', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, counted: Number(counted), note }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg(j.message ?? 'Could not close the drawer.'); return; }
      const diff = Number(j.close?.difference_cents ?? 0);
      const text = diff === 0 ? t('cash.match') : diff > 0 ? t('cash.over', { n: money(diff, drawer?.currency ?? '') }) : t('cash.short', { n: money(-diff, drawer?.currency ?? '') });
      setMsg(`${t('cash.saved')}. ${text}`);
      setCounted(''); setNote('');
      await load();
    } finally { setBusy(false); }
  }

  if (!drawer) return null;
  const cur = drawer.currency;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 font-semibold">{t('cash.title')}</h2>
      <p className="text-sm text-slate-600">{t('cash.today')}: <strong className="tabular text-slate-900">{money(drawer.expected_cents, cur)}</strong></p>
      {drawer.expected_cents === 0 && <p className="mt-1 text-xs text-slate-400">{t('cash.none')}</p>}

      <form onSubmit={close} className="mt-3 grid gap-2">
        <label className="space-y-1 text-xs text-slate-500">{t('cash.count')} ({cur})
          <input type="number" min={0} step="0.01" required value={counted} onChange={(e) => setCounted(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm text-slate-900" />
        </label>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('cash.note')} maxLength={200}
          className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm" />
        <button disabled={busy || counted === ''} className="rounded-lg bg-navy py-2 text-sm font-semibold text-white disabled:opacity-50">
          {t('cash.close')}
        </button>
      </form>
      {msg && <p role="status" className="mt-2 text-sm text-slate-700">{msg}</p>}

      {drawer.closes.length > 0 && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <p className="mb-1 text-xs font-medium uppercase tracking-wider text-slate-400">{t('cash.closes')}</p>
          <ul className="space-y-1 text-xs text-slate-600">
            {drawer.closes.map((c) => (
              <li key={c.id} className="tabular">
                {new Date(c.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · {money(c.counted_cents, cur)} ({c.difference_cents === 0 ? t('cash.match') : c.difference_cents > 0 ? t('cash.over', { n: money(c.difference_cents, cur) }) : t('cash.short', { n: money(-c.difference_cents, cur) })})
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
