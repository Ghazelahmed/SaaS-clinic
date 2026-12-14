'use client';

import { useCallback, useEffect, useState } from 'react';
import { staffFetch } from '@/lib/staff-session';
import { EXPENSE_CATEGORIES } from '@/lib/expense-rules';

interface Expense { id: string; expense_date: string; category: string; amount_cents: number; note: string | null }
interface Listing { items: Expense[]; total_cents: number; by_category: Record<string, number> }

const input = 'w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm';
const money = (cents: number) => (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const CATEGORY_LABEL: Record<string, string> = {
  rent: 'Rent', salaries: 'Salaries', supplies: 'Supplies', utilities: 'Utilities', equipment: 'Equipment', other: 'Other',
};

/** Expenses for a month, so the clinic can see what is left after the money it collected. */
export function AdminExpenses({ slug }: { slug: string }) {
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
      if (!r.ok) { setMsg({ kind: 'err', text: j.message ?? 'Could not save the expense.' }); return; }
      setAmount(''); setNote('');
      setMsg({ kind: 'ok', text: 'Expense saved.' });
      await load();
    } finally { setBusy(false); }
  }

  async function remove(id: string) {
    if (!window.confirm('Remove this expense?')) return;
    const r = await staffFetch('/api/admin/expenses', {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clinic: slug, id }),
    });
    if (r.ok) await load(); else setMsg({ kind: 'err', text: 'Could not remove the expense.' });
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-navy">Expenses</h2>
          <p className="text-sm text-slate-500">Rent, salaries, supplies and other costs. Shown against collected money in the dashboard.</p>
        </div>
        <div className="flex items-end gap-2 text-sm">
          <label className="space-y-1">From<input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="space-y-1">To<input type="date" className={input} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
      </div>

      {list && (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3 text-sm"><p className="text-slate-500">Total expenses</p><p className="tabular text-lg font-semibold">{money(list.total_cents)}</p></div>
          <div className="rounded-xl bg-slate-50 p-3 text-sm sm:col-span-2">
            <p className="text-slate-500">By category</p>
            <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-slate-700">
              {Object.entries(list.by_category).length === 0 ? <span className="text-slate-400">None in this range</span> :
                Object.entries(list.by_category).map(([c, v]) => <span key={c} className="tabular">{CATEGORY_LABEL[c] ?? c}: {money(v)}</span>)}
            </p>
          </div>
        </div>
      )}

      <form onSubmit={add} className="mt-5 grid gap-3 md:grid-cols-6">
        <label className="space-y-1 text-sm">Date<input type="date" className={input} required value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="space-y-1 text-sm">Category
          <select className={input} value={category} onChange={(e) => setCategory(e.target.value)}>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm">Amount<input type="number" min={0} step="0.01" className={input} required value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="space-y-1 text-sm md:col-span-2">Note (optional)<input className={input} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <button disabled={busy} className="self-end rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white disabled:opacity-50">Add expense</button>
      </form>
      {msg && <p role="status" className={`mt-3 text-sm ${msg.kind === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</p>}

      {list && list.items.length > 0 && (
        <ul className="mt-5 divide-y divide-slate-100 text-sm">
          {list.items.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="tabular w-24 text-slate-500">{e.expense_date}</span>
              <span className="w-28">{CATEGORY_LABEL[e.category] ?? e.category}</span>
              <span className="tabular w-28 font-medium">{money(e.amount_cents)}</span>
              <span className="min-w-0 flex-1 truncate text-slate-500">{e.note ?? ''}</span>
              <button onClick={() => remove(e.id)} className="text-xs text-rose-700 hover:underline">Remove</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
