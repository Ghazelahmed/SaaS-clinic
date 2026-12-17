'use client';

import { useEffect, useState } from 'react';
import { Check, Loader2, Save } from 'lucide-react';
import { DEFAULT_SETTINGS, sanitizeSettings, type ClinicSettings } from '@/lib/settings';
import { StaffSignIn } from './staff-sign-in';
import { readSession, staffFetch } from '@/lib/staff-session';
import { useI18n } from './i18n-provider';

type Section = 'tv' | 'booking' | 'reception' | 'printing';

// Defined at module level so React keeps the same component identity across renders.
// (Declaring them inside the page would remount them on every keystroke and drop focus.)
function Card({ title, onReset, children }: { title: string; onReset: () => void; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">{title}</h2>
        <button type="button" onClick={onReset} className="text-xs text-slate-500 hover:underline">{t('admin.set.reset')}</button>
      </div>
      <div className="divide-y divide-slate-100">{children}</div>
    </section>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start justify-between gap-4 py-2.5">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-5 w-5 cursor-pointer accent-teal-700" />
    </label>
  );
}

function Select({ label, value, options, onChange }: { label: string; value: number; options: number[]; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full rounded-lg border border-slate-200 px-3 py-2">
        {options.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
  );
}

/** Admin panel for what each screen shows. Owner or admin sign-in required. */
export default function AdminSettings({ slug }: { slug: string }) {
  const { t } = useI18n();
  const [signedIn, setSignedIn] = useState(false);
  const [settings, setSettings] = useState<ClinicSettings | null>(null);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSignedIn(!!readSession());
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    staffFetch(`/api/admin/settings?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' })
      .then(async (r) => {
        if (r.status === 403) throw new Error('forbidden');
        if (!r.ok) throw new Error('load');
        return r.json();
      })
      .then((d) => setSettings(sanitizeSettings(d.settings)))
      .catch((e: Error) => {
        if (e.message === 'signed_out') setSignedIn(false);
        else setError(e.message === 'forbidden' ? t('admin.dash.errForbidden') : t('admin.dash.errLoad'));
      });
  }, [signedIn, slug]);

  function setField<S extends Section>(section: S, key: keyof ClinicSettings[S], value: unknown) {
    setStatus('idle');
    setSettings((prev) => (prev ? { ...prev, [section]: { ...prev[section], [key]: value } } : prev));
  }

  function resetSection(section: Section) {
    setStatus('idle');
    setSettings((prev) => (prev ? { ...prev, [section]: DEFAULT_SETTINGS[section] } : prev));
  }

  async function save() {
    if (!settings || !signedIn) return;
    setStatus('saving');
    setError(null);
    try {
      const r = await staffFetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, patch: settings }),
      });
      if (!r.ok) throw new Error('save');
      const d = await r.json();
      setSettings(sanitizeSettings(d.settings));
      setStatus('saved');
    } catch (e) {
      setStatus('error');
      if (e instanceof Error && e.message === 'signed_out') setSignedIn(false);
      setError(t('admin.set.saveFailed'));
    }
  }

  if (!signedIn) {
    return <StaffSignIn title={t('admin.dash.signin')} onSignedIn={() => setSignedIn(true)} />;
  }

  if (!settings) {
    return <div className="p-8 text-slate-500">{error ?? <><Loader2 className="inline animate-spin" size={16} /> {t('admin.set.loading')}</>}</div>;
  }

  const s = settings;

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-6 md:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-brand">{t('admin.dash.eyebrow')}</p>
          <h1 className="text-2xl font-semibold">{t('admin.set.title')}</h1>
          <p className="text-sm text-slate-500">{t('admin.set.intro')}</p>
        </div>
        <button onClick={save} disabled={status === 'saving'} className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 font-medium text-white shadow-sm disabled:opacity-60">
          {status === 'saving' ? <Loader2 size={16} className="animate-spin" /> : status === 'saved' ? <Check size={16} /> : <Save size={16} />}
          {status === 'saved' ? t('admin.set.saved') : t('admin.set.save')}
        </button>
      </header>

      {error && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      <Card title={t('admin.set.cardTv')} onReset={() => resetSection('tv')}>
        <Toggle label={t('admin.set.tvDept')} checked={s.tv.showDepartment} onChange={(v) => setField('tv', 'showDepartment', v)} />
        <Toggle label={t('admin.set.tvDoctor')} hint={t('admin.set.tvDoctorHint')} checked={s.tv.showDoctor} onChange={(v) => setField('tv', 'showDoctor', v)} />
        <Toggle label={t('admin.set.tvRoom')} checked={s.tv.showRoom} onChange={(v) => setField('tv', 'showRoom', v)} />
        <Toggle label={t('admin.set.tvWait')} checked={s.tv.showEstWait} onChange={(v) => setField('tv', 'showEstWait', v)} />
        <Toggle label={t('admin.set.tvUrgent')} checked={s.tv.showUrgentBadge} onChange={(v) => setField('tv', 'showUrgentBadge', v)} />
        <Toggle label={t('admin.set.tvVoice')} checked={s.tv.voiceDefault} onChange={(v) => setField('tv', 'voiceDefault', v)} />
        <div className="grid gap-4 py-2.5 sm:grid-cols-2">
          <Select label={t('admin.set.tvUpNext')} value={s.tv.upNextRows} options={[3, 4, 5, 6, 8, 10]} onChange={(v) => setField('tv', 'upNextRows', v)} />
          <Select label={t('admin.set.tvExtra')} value={s.tv.servingCards} options={[0, 1, 2, 3, 4]} onChange={(v) => setField('tv', 'servingCards', v)} />
        </div>
        <label className="block py-2.5">
          <span className="mb-1 block text-sm font-medium">{t('admin.set.tvFooter')}</span>
          <input value={s.tv.footerText} maxLength={200} onChange={(e) => setField('tv', 'footerText', e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
        </label>
      </Card>

      <Card title={t('admin.set.cardBooking')} onReset={() => resetSection('booking')}>
        <Toggle label={t('admin.set.bkPrices')} checked={s.booking.showPrices} onChange={(v) => setField('booking', 'showPrices', v)} />
        <Toggle label={t('admin.set.bkDuration')} checked={s.booking.showDuration} onChange={(v) => setField('booking', 'showDuration', v)} />
        <Toggle label={t('admin.set.bkRoom')} checked={s.booking.showDoctorRoom} onChange={(v) => setField('booking', 'showDoctorRoom', v)} />
        <Toggle label={t('admin.set.bkNotes')} checked={s.booking.showNotes} onChange={(v) => setField('booking', 'showNotes', v)} />
        <Toggle label={t('admin.set.bkCalendar')} checked={s.booking.calendarReminders} onChange={(v) => setField('booking', 'calendarReminders', v)} />
        <div className="grid gap-4 py-2.5 sm:grid-cols-2">
          <Select label={t('admin.set.bkNotice')} value={s.booking.minLeadMinutes} options={[0, 15, 30, 60, 120, 240]} onChange={(v) => setField('booking', 'minLeadMinutes', v)} />
          <Select label={t('admin.set.bkAhead')} value={s.booking.maxDaysAhead} options={[7, 14, 30, 60, 90, 180]} onChange={(v) => setField('booking', 'maxDaysAhead', v)} />
        </div>
      </Card>

      <Card title={t('admin.set.cardPrint')} onReset={() => resetSection('printing')}>
        <label className="block space-y-1 text-sm">
          <span className="text-slate-600">{t('admin.set.prHeader')}</span>
          <input value={s.printing.headerText} maxLength={60} onChange={(e) => setField('printing', 'headerText', e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-3 py-2" />
        </label>
        <label className="mt-3 block space-y-1 text-sm">
          <span className="text-slate-600">{t('admin.set.prPaper')}</span>
          <select value={s.printing.paperWidth} onChange={(e) => setField('printing', 'paperWidth', Number(e.target.value))}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2">
            <option value={80}>80 mm</option>
            <option value={58}>58 mm</option>
          </select>
        </label>
      </Card>

      <Card title={t('admin.set.cardReception')} onReset={() => resetSection('reception')}>
        <Toggle label={t('admin.set.rcPhone')} hint={t('admin.set.rcPhoneHint')} checked={s.reception.showPatientPhone} onChange={(v) => setField('reception', 'showPatientPhone', v)} />
        <Toggle label={t('admin.set.rcWait')} checked={s.reception.showEstWait} onChange={(v) => setField('reception', 'showEstWait', v)} />
        <Toggle label={t('admin.set.rcQr')} checked={s.reception.showQrOnTicket} onChange={(v) => setField('reception', 'showQrOnTicket', v)} />
      </Card>

      {status === 'error' && <p className="text-sm text-rose-700">{t('admin.set.saveErr')}</p>}
    </div>
  );
}
