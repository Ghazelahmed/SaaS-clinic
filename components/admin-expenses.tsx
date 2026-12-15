'use client';

import { useCallback, useEffect, useState } from 'react';
import { staffFetch } from '@/lib/staff-session';
import { EXPENSE_CATEGORIES } from '@/lib/expense-rules';
import { useI18n } from './i18n-provider';
import type { MessageKey } from '@/lib/i18n/messages';

interface Expense { id: string; expense_date: string; category: string; amount_cents: number; note: string | null }
interface Listing { items: Expense[]; total_cents: number; by_category: Record<string, number> }

const input = 'w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm';
const CATEGORY_KEY: Record<string, MessageKey> = {
  rent: 'admin.cat.rent', salaries: 'admin.cat.salaries', supplies: 'admin.cat.supplies',
  utilities: 'admin.cat.utilities', equipment: 'admin.cat.equipment', other: 'admin.cat.other',
};

/** Expenses for a month, so the clinic can see what is left after the money it collected. */
export function AdminExpenses({ slug }: { slug: string }) {
  const { t, intlTag } = useI18n();
  const money = (cents: number) => (cents / 100).toLocaleString(intlTag, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const categoryLabel = (c: string) => (CATEGORY_KEY[c] ? t(CATEGORY_KEY[c]) : c);
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [list, setList] = useState<Listing | null>(null);
  const [date, setDate] = useState(today);
  const [category, setCategory] = useState<string>('rent');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await staffFetch(`/api/admin/expenses?clinic=${encodeURIComponent(slug)}&from=${from}&to=${to}`, { cache: 'no-store' }).catch(() => null);
    if (r?.ok) setList(await r.json());
  }, [slug, from, to]);

  useEffect(() => { load(); }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const r = await staffFetch('/api/admin/expenses', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, expense_date: date, category, amount: Number(amount), note }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ kind: 'err', text: j.message ?? t('admin.exp.errSave') }); return; }
      setAmount(''); setNote('');
      setMsg({ kind: 'ok', text: t('admin.exp.saved') });
      await load();
    } finally { setBusy(false); }
  }

  async function remove(id: string) {
    if (!window.confirm(t('admin.exp.confirmRemove'))) return;
    const r = await staffFetch('/api/admin/expenses', {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clinic: slug, id }),
    });
    if (r.ok) await load(); else setMsg({ kind: 'err', text: t('admin.exp.errRemove') });
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-navy">{t('admin.exp.title')}</h2>
          <p className="text-sm text-slate-500">{t('admin.exp.intro')}</p>
        </div>
        <div className="flex items-end gap-2 text-sm">
          <label className="space-y-1">{t('admin.exp.from')}<input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="space-y-1">{t('admin.exp.to')}<input type="date" className={input} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
      </div>

      {list && (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3 text-sm"><p className="text-slate-500">{t('admin.exp.total')}</p><p className="tabular text-lg font-semibold">{money(list.total_cents)}</p></div>
          <div className="rounded-xl bg-slate-50 p-3 text-sm sm:col-span-2">
            <p className="text-slate-500">{t('admin.exp.byCategory')}</p>
            <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-slate-700">
              {Object.entries(list.by_category).length === 0 ? <span className="text-slate-400">{t('admin.exp.none')}</span> :
                Object.entries(list.by_category).map(([c, v]) => <span key={c} className="tabular">{categoryLabel(c)}: {money(v)}</span>)}
            </p>
          </div>
        </div>
      )}

      <form onSubmit={add} className="mt-5 grid gap-3 md:grid-cols-6">
        <label className="space-y-1 text-sm">{t('admin.exp.date')}<input type="date" className={input} required value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="space-y-1 text-sm">{t('admin.exp.category')}
          <select className={input} value={category} onChange={(e) => setCategory(e.target.value)}>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm">{t('admin.exp.amount')}<input type="number" min={0} step="0.01" className={input} required value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="space-y-1 text-sm md:col-span-2">{t('admin.exp.note')}<input className={input} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <button disabled={busy} className="self-end rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white disabled:opacity-50">{t('admin.exp.add')}</button>
      </form>
      {msg && <p role="status" className={`mt-3 text-sm ${msg.kind === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</p>}

      {list && list.items.length > 0 && (
        <ul className="mt-5 divide-y divide-slate-100 text-sm">
          {list.items.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="tabular w-24 text-slate-500">{e.expense_date}</span>
              <span className="w-28">{categoryLabel(e.category)}</span>
              <span className="tabular w-28 font-medium">{money(e.amount_cents)}</span>
              <span className="min-w-0 flex-1 truncate text-slate-500">{e.note ?? ''}</span>
              <button onClick={() => remove(e.id)} className="text-xs text-rose-700 hover:underline">{t('admin.exp.remove')}</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
