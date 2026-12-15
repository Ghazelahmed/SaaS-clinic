'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useI18n } from './i18n-provider';

const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';

/** First-time setup: creates the clinic and the first owner login. Closes after that. */
export default function SetupForm() {
  const { t } = useI18n();
  const [status, setStatus] = useState<{ closed: boolean; setupEnabled: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [form, setForm] = useState({
    token: '', clinic_name: '', slug: 'atlas-polyclinic', timezone: 'Africa/Algiers',
    full_name: '', email: '', password: '',
  });

  useEffect(() => {
    fetch(`/api/setup?clinic=${encodeURIComponent(form.slug)}`, { cache: 'no-store' })
      .then((r) => r.json()).then(setStatus).catch(() => setStatus({ closed: false, setupEnabled: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const r = await fetch('/api/setup', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ kind: 'err', text: j.message ?? t('setup.failed') }); return; }
      setMsg({ kind: 'ok', text: `Done. Sign in at /admin/clinic with ${j.email}.` });
      setStatus({ closed: true, setupEnabled: true });
    } catch {
      setMsg({ kind: 'err', text: t('setup.network') });
    } finally {
      setBusy(false);
    }
  }

  if (!status) return null;
  if (!status.setupEnabled) {
    return <Notice>{t('setup.notEnabled')}</Notice>;
  }
  if (status.closed) {
    return (
      <Notice>
        {t('setup.already')} <Link className="text-brand underline" href="/admin/clinic">{t('setup.signinLink')}</Link>.
      </Notice>
    );
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-xl space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div>
        <h1 className="text-xl font-semibold text-navy">{t('setup.title')}</h1>
        <p className="mt-1 text-sm text-slate-500">{t('setup.intro')}</p>
      </div>
      <label className="block space-y-1 text-sm">{t('setup.code')}
        <input className={input} type="password" required value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} />
      </label>
      <label className="block space-y-1 text-sm">{t('setup.clinicName')}
        <input className={input} required minLength={2} value={form.clinic_name} onChange={(e) => setForm({ ...form, clinic_name: e.target.value })} />
      </label>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block space-y-1 text-sm">{t('setup.slug')}
          <input className={input} required pattern="[a-z0-9-]{3,60}" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })} />
        </label>
        <label className="block space-y-1 text-sm">{t('setup.timezone')}
          <input className={input} required value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
        </label>
      </div>
      <hr className="border-slate-200" />
      <label className="block space-y-1 text-sm">{t('setup.yourName')}
        <input className={input} required minLength={2} value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
      </label>
      <label className="block space-y-1 text-sm">{t('setup.yourEmail')}
        <input className={input} type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      </label>
      <label className="block space-y-1 text-sm">{t('setup.password')}
        <input className={input} type="password" required minLength={10} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
      </label>
      <button disabled={busy} className="w-full rounded-xl bg-brand px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60">
        {busy ? t('setup.busy') : t('setup.submit')}
      </button>
      {msg && <p className={`text-sm ${msg.kind === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</p>}
    </form>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-700 shadow-sm">{children}</div>;
}
