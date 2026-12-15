'use client';

import { useEffect, useState } from 'react';
import { useI18n } from './i18n-provider';
import LocaleSwitcher from './locale-switcher';

const input = 'w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm';

/**
 * Opens from the reset email. The sign-in service puts a short-lived token in the address,
 * and the new password is saved with it. Nothing is stored on the server by this page.
 */
export function StaffReset() {
  const { t, dir } = useI18n();
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const access = params.get('access_token');
    setToken(access ?? '');
    if (access) window.history.replaceState(null, '', window.location.pathname); // keep the token out of the address bar
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (password.length < 10) { setMsg({ kind: 'err', text: t('reset.short') }); return; }
    if (password !== again) { setMsg({ kind: 'err', text: t('reset.mismatch') }); return; }
    setBusy(true);
    try {
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
      const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
      const r = await fetch(`${base}/auth/v1/user`, {
        method: 'PUT',
        headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (!r.ok) { setMsg({ kind: 'err', text: t('reset.expired') }); return; }
      setMsg({ kind: 'ok', text: t('reset.done') });
      setPassword(''); setAgain('');
    } catch {
      setMsg({ kind: 'err', text: t('reset.network') });
    } finally { setBusy(false); }
  }

  return (
    <main dir={dir} className="mx-auto max-w-md p-6 md:p-10">
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-2xl font-semibold text-navy">{t('reset.title')}</h1>
        <LocaleSwitcher />
      </div>
      {token === null ? (
        <p className="mt-4 text-slate-500">{t('reset.loading')}</p>
      ) : token === '' ? (
        <p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{t('reset.needLink')}</p>
      ) : (
        <form onSubmit={save} className="mt-6 space-y-4">
          <label className="block space-y-1 text-sm">{t('reset.new')}
            <input type="password" className={input} minLength={10} required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          </label>
          <label className="block space-y-1 text-sm">{t('reset.again')}
            <input type="password" className={input} minLength={10} required value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
          </label>
          <button disabled={busy} className="w-full rounded-xl bg-brand py-2.5 font-semibold text-white disabled:opacity-50">{t('reset.save')}</button>
        </form>
      )}
      {msg && <p role="status" className={`mt-4 rounded-xl p-3 text-sm ${msg.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{msg.text}</p>}
    </main>
  );
}
