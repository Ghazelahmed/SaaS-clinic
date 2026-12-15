'use client';

import { useState } from 'react';
import { signIn } from '@/lib/staff-session';
import { useI18n } from './i18n-provider';
import LocaleSwitcher from './locale-switcher';

/** Email and password sign-in for staff, in the chosen language. */
export function StaffSignIn({ title, onSignedIn }: { title: string; onSignedIn: () => void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
      onSignedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('signin.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto mt-24 max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-lg font-semibold text-navy">{title}</h1>
        <LocaleSwitcher />
      </div>
      <input
        type="email"
        required
        autoComplete="username"
        placeholder={t('signin.email')}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="w-full rounded-xl border border-slate-300 px-3 py-2"
      />
      <input
        type="password"
        required
        autoComplete="current-password"
        placeholder={t('signin.password')}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className="w-full rounded-xl border border-slate-300 px-3 py-2"
      />
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button
        disabled={busy}
        className="w-full rounded-xl bg-brand py-2.5 font-medium text-white disabled:opacity-60"
      >
        {busy ? t('signin.busy') : t('signin.submit')}
      </button>
    </form>
  );
}
