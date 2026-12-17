'use client';

import { useEffect, useState } from 'react';
import { Archive, Download, Loader2, Upload } from 'lucide-react';
import { StaffSignIn } from './staff-sign-in';
import { readSession, staffFetch } from '@/lib/staff-session';
import { useI18n } from './i18n-provider';

type RestoreResult = { ok: true; clinic: boolean; tables: Record<string, number> };

/** Download a full backup of the clinic, or restore one. Owners and admins only. */
export default function AdminBackup({ slug }: { slug: string }) {
  const { t } = useI18n();
  const [checked, setChecked] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<'download' | 'restore' | null>(null);
  const [result, setResult] = useState<RestoreResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setSignedIn(!!readSession()); setChecked(true); }, []);

  if (!checked) return null;
  if (!signedIn) return <StaffSignIn title={t('admin.dash.signin')} onSignedIn={() => setSignedIn(true)} />;

  const url = `/api/admin/backup?clinic=${encodeURIComponent(slug)}`;

  async function download() {
    setBusy('download');
    setError(null);
    try {
      const res = await staffFetch(url);
      if (!res.ok) throw new Error('download');
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'clinic-backup.xlsx';
      const blob = await res.blob();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = name;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch {
      setError(t('admin.bk.error'));
    } finally {
      setBusy(null);
    }
  }

  async function restore() {
    if (!file || !window.confirm(t('admin.bk.confirm'))) return;
    setBusy('restore');
    setError(null);
    setResult(null);
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await staffFetch(url, { method: 'POST', body });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setError(typeof json?.error === 'string' ? json.error : t('admin.bk.error'));
      } else {
        setResult(json as RestoreResult);
      }
    } catch {
      setError(t('admin.bk.error'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Archive className="h-6 w-6 text-teal-700" />{t('admin.bk.title')}</h1>
        <p className="mt-1 text-sm text-slate-600">{t('admin.bk.intro')}</p>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <button
          type="button"
          onClick={download}
          disabled={busy !== null}
          className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 font-medium text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {busy === 'download' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          {busy === 'download' ? t('admin.bk.working') : t('admin.bk.downloadBtn')}
        </button>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{t('admin.bk.warn')}</p>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">{t('admin.bk.pick')}</span>
          <input
            type="file"
            accept=".xlsx"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); setError(null); }}
            className="block w-full text-sm"
          />
        </label>
        {!file && <p className="text-xs text-slate-500">{t('admin.bk.none')}</p>}
        <button
          type="button"
          onClick={restore}
          disabled={!file || busy !== null}
          className="inline-flex items-center gap-2 rounded-xl border border-teal-700 px-4 py-2.5 font-medium text-teal-800 hover:bg-teal-50 disabled:opacity-50"
        >
          {busy === 'restore' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {busy === 'restore' ? t('admin.bk.working') : t('admin.bk.restoreBtn')}
        </button>

        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {result && (
          <div className="rounded-xl bg-teal-50 p-3 text-sm text-teal-900">
            <p className="font-medium">{t('admin.bk.done')}</p>
            {result.clinic && <p>{t('admin.bk.clinicUpdated')}</p>}
            <p className="mt-1 font-medium">{t('admin.bk.rows')}</p>
            <ul className="list-inside list-disc">
              {Object.entries(result.tables).map(([name, n]) => <li key={name}>{name}: {n}</li>)}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
