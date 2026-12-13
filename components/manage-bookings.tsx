'use client';
import { normalizePhone } from '@/lib/phone';

import { useState } from 'react';
import LocaleSwitcher from './locale-switcher';
import { useI18n } from './i18n-provider';

interface Visit { id: string; startsAt: string; service: string; doctor: string; cancelable: boolean }

const field = 'w-full rounded-xl border border-slate-300 px-3 py-2';

/**
 * Patients see their upcoming visits after verifying their phone with a code, and can cancel one.
 * English only for now.
 */
export default function ManageBookings({ clinicSlug }: { clinicSlug: string }) {
  const { dir, intlTag, locale } = useI18n();
  const [phone, setPhone] = useState('');
  const [token, setToken] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [step, setStep] = useState<'phone' | 'code' | 'visits'>('phone');
  const [visits, setVisits] = useState<Visit[]>([]);
  const [cutoff, setCutoff] = useState(3);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const cleanPhone = () => normalizePhone(phone) ?? phone;

  async function post(path: string, body: unknown) {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    return { ok: !!r?.ok, status: r?.status ?? 0, j };
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await post('/api/otp', { phone: cleanPhone(), locale });
    setBusy(false);
    if (!res.ok) { setMsg({ kind: 'err', text: res.j.message ?? 'Could not send the code.' }); return; }
    setToken(res.j.token); setDevCode(res.j.devCode ?? null); setStep('code');
  }

  async function loadVisits(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await post('/api/my-bookings', { action: 'list', clinic: clinicSlug, patientPhone: cleanPhone(), otpToken: token, otpCode: code });
    setBusy(false);
    if (!res.ok) { setMsg({ kind: 'err', text: res.j.message ?? 'Could not load your visits.' }); return; }
    setVisits(res.j.visits ?? []);
    setCutoff(res.j.cutoffHours ?? 3);
    setStep('visits');
  }

  async function cancel(id: string) {
    if (!window.confirm('Cancel this visit?')) return;
    setBusy(true); setMsg(null);
    const res = await post('/api/my-bookings', {
      action: 'cancel', clinic: clinicSlug, appointmentId: id, patientPhone: cleanPhone(), otpToken: token, otpCode: code,
    });
    setBusy(false);
    if (!res.ok) { setMsg({ kind: 'err', text: res.j.message ?? 'Could not cancel the visit.' }); return; }
    setMsg({ kind: 'ok', text: 'Your visit is canceled.' });
    setVisits((v) => v.filter((x) => x.id !== id));
  }

  const when = (iso: string) =>
    new Intl.DateTimeFormat(intlTag, { dateStyle: 'medium', timeStyle: 'short', numberingSystem: 'latn' } as Intl.DateTimeFormatOptions).format(new Date(iso));

  return (
    <main dir={dir} className="mx-auto max-w-md space-y-5 p-6">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-navy">Manage my visits</h1>
          <p className="mt-1 text-sm text-slate-500">See your upcoming visits and cancel one. We check your phone with a code first.</p>
        </div>
        <LocaleSwitcher />
      </header>

      {msg && (
        <p role="status" className={`rounded-xl p-3 text-sm ${msg.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{msg.text}</p>
      )}

      {step === 'phone' && (
        <form onSubmit={sendCode} className="space-y-3">
          <label className="block space-y-1 text-sm">WhatsApp number (with country code)
            <input className={field} required inputMode="tel" placeholder="+213 555 123 456" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <button disabled={busy} className="w-full rounded-xl bg-brand py-2.5 font-medium text-white disabled:opacity-60">Send code</button>
        </form>
      )}

      {step === 'code' && (
        <form onSubmit={loadVisits} className="space-y-3">
          <label className="block space-y-1 text-sm">Enter the 4-digit code
            <input className={`${field} tabular text-center text-2xl tracking-[0.4em]`} required inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>
          {devCode && <p className="text-xs text-slate-400">Test code: {devCode}</p>}
          <button disabled={busy} className="w-full rounded-xl bg-brand py-2.5 font-medium text-white disabled:opacity-60">Show my visits</button>
        </form>
      )}

      {step === 'visits' && (
        <section className="space-y-3">
          {visits.length === 0 && <p className="text-slate-500">You have no upcoming visits.</p>}
          {visits.map((v) => (
            <div key={v.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="font-medium">{v.service} with {v.doctor}</p>
              <p className="text-sm text-slate-500">{when(v.startsAt)}</p>
              {v.cancelable ? (
                <button disabled={busy} onClick={() => cancel(v.id)} className="mt-3 rounded-xl border border-rose-300 px-3 py-1.5 text-sm text-rose-700 disabled:opacity-60">
                  Cancel this visit
                </button>
              ) : (
                <p className="mt-3 text-xs text-slate-500">
                  Cancellation is only possible on the day of the visit, up to {cutoff} hours before it. Please call the clinic for changes.
                </p>
              )}
            </div>
          ))}
          <p className="text-sm text-slate-500">
            To change the time, cancel and book a new visit. <a className="font-medium text-brand underline" href={`/book/${encodeURIComponent(clinicSlug)}`}>Book a new visit</a>
          </p>
        </section>
      )}
    </main>
  );
}
