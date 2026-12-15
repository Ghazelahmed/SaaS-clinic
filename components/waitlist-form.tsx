'use client';
import { normalizePhone } from '@/lib/phone';

import { useEffect, useState } from 'react';
import { localName } from '@/lib/localized';
import { useI18n } from './i18n-provider';
import LocaleSwitcher from './locale-switcher';

interface Catalogue {
  doctors: { id: string; full_name: string }[];
  services: { id: string; name: string; name_fr?: string | null; name_ar?: string | null }[];
}

const field = 'w-full rounded-xl border border-slate-300 px-3 py-2';

/** Patient form to join the waitlist: pick doctor, service and day, verify the phone with a code, then join. */
export default function WaitlistForm({ clinicSlug }: { clinicSlug: string }) {
  const { t, dir, locale } = useI18n();
  const [cat, setCat] = useState<Catalogue | null>(null);
  const [doctorId, setDoctorId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [step, setStep] = useState<'form' | 'code' | 'done'>('form');
  const [token, setToken] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [already, setAlready] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/catalogue?clinic=${encodeURIComponent(clinicSlug)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((c: Catalogue) => {
        setCat(c);
        setDoctorId(c.doctors[0]?.id ?? '');
        setServiceId(c.services[0]?.id ?? '');
      })
      .catch(() => setMsg('error'));
  }, [clinicSlug]);

  const cleanPhone = () => normalizePhone(phone) ?? phone;

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const r = await fetch('/api/otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: cleanPhone(), locale }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r || !r.ok) { setMsg(j.message ?? t('wl.error')); return; }
    setToken(j.token);
    setDevCode(j.devCode ?? null);
    setStep('code');
  }

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const r = await fetch('/api/waitlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clinic: clinicSlug, doctorId, serviceId, date, patientName: name,
        patientPhone: cleanPhone(), otpToken: token, otpCode: code, locale,
      }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r) { setMsg(t('wl.error')); return; }
    if (r.status === 429) { setMsg(t('wl.locked')); return; }
    if (!r.ok) { setMsg(j.message ?? t('wl.error')); return; }
    setAlready(r.status === 200);
    setStep('done');
  }

  return (
    <main dir={dir} className="mx-auto max-w-md space-y-5 p-6">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-navy">{t('wl.title')}</h1>
          <p className="mt-1 text-sm text-slate-500">{t('wl.intro')}</p>
        </div>
        <LocaleSwitcher />
      </header>

      {msg && msg !== 'error' && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{msg}</p>}
      {msg === 'error' && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{t('wl.error')}</p>}

      {step === 'done' && (
        <p className="rounded-xl bg-emerald-50 p-4 text-emerald-800">
          {already ? t('wl.alreadyWaiting') : t('wl.done')}
        </p>
      )}

      {step === 'form' && cat && (
        <form onSubmit={sendCode} className="space-y-3">
          <label className="block space-y-1 text-sm">{t('wl.doctor')}
            <select className={field} value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
              {cat.doctors.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
            </select>
          </label>
          <label className="block space-y-1 text-sm">{t('wl.service')}
            <select className={field} value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              {cat.services.map((s) => <option key={s.id} value={s.id}>{localName(s, locale)}</option>)}
            </select>
          </label>
          <label className="block space-y-1 text-sm">{t('wl.date')}
            <input className={field} type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="block space-y-1 text-sm">{t('wl.name')}
            <input className={field} required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="block space-y-1 text-sm">{t('wl.phone')}
            <input className={field} required inputMode="tel" placeholder="+213 555 123 456" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <button disabled={busy} className="w-full rounded-xl bg-brand py-2.5 font-medium text-white disabled:opacity-60">
            {t('wl.sendCode')}
          </button>
        </form>
      )}

      {step === 'code' && (
        <form onSubmit={join} className="space-y-3">
          <label className="block space-y-1 text-sm">{t('wl.code')}
            <input className={`${field} tabular text-center text-2xl tracking-[0.4em]`} required inputMode="numeric" maxLength={4} pattern="[0-9]{4}" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>
          {devCode && <p className="text-xs text-slate-400">Test code: {devCode}</p>}
          <button disabled={busy} className="w-full rounded-xl bg-brand py-2.5 font-medium text-white disabled:opacity-60">
            {t('wl.join')}
          </button>
        </form>
      )}
    </main>
  );
}
