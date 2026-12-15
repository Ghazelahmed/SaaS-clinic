'use client';

import { useState } from 'react';
import { staffFetch } from '@/lib/staff-session';
import { useI18n } from './i18n-provider';

const METHODS = ['cash', 'card', 'transfer', 'cheque', 'other'] as const;
const METHOD_KEY = {
  cash: 'admin.method.cash', card: 'admin.method.card', transfer: 'admin.method.transfer', cheque: 'admin.method.cheque', other: 'admin.method.other',
} as const;

/** Reception records a payment against one visit. Refunds and discounts stay with owners and admins. */
export default function RecordPayment({ slug, appointmentId, onDone }: { slug: string; appointmentId: string; onDone: () => void }) {
  const { t } = useI18n();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<(typeof METHODS)[number]>('cash');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true); setErr(null);
    try {
      const r = await staffFetch('/api/payments', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, appointment_id: appointmentId, amount: Number(amount), method, kind: 'payment' }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.message ?? t('rec.payErr')); return; }
      onDone();
    } catch {
      setErr(t('rec.payErr'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3 text-sm">
      <input type="number" min={0} step="0.01" required placeholder={t('rec.payAmount')} value={amount}
        onChange={(e) => setAmount(e.target.value)} className="tabular w-28 rounded-lg border border-slate-300 px-2.5 py-1.5" />
      <select value={method} onChange={(e) => setMethod(e.target.value as (typeof METHODS)[number])} className="rounded-lg border border-slate-300 px-2.5 py-1.5">
        {METHODS.map((m) => <option key={m} value={m}>{t(METHOD_KEY[m])}</option>)}
      </select>
      <button type="submit" disabled={busy || !(Number(amount) > 0)} className="rounded-lg bg-brand px-3 py-1.5 font-medium text-white disabled:opacity-50">{t('admin.dash.save')}</button>
      {err && <span className="text-rose-700">{err}</span>}
    </form>
  );
}
