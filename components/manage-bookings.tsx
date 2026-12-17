'use client';

import { useState } from 'react';
import { normalizePhone } from '@/lib/phone';
import LocaleSwitcher from './locale-switcher';
import { localName } from '@/lib/localized';
import { REMINDER_KEY, REMINDER_OPTIONS, type ReminderMinutes } from '@/lib/calendar-reminders';
import { useI18n } from './i18n-provider';

interface Visit { id: string; startsAt: string; service: string; service_fr?: string | null; service_ar?: string | null; doctor: string; cancelable: boolean; changeable: boolean }
interface CalendarState {
  enabled: boolean; reminderMinutes: ReminderMinutes; feedUrl: string; subscribeUrl: string;
}
interface BalanceView {
  currency: string; owed_cents: number; paid_cents: number; balance_cents: number;
  visits: { id: string; startsAt: string; status: string; service: string; service_fr?: string | null; service_ar?: string | null; doctor: string; owed_cents: number; paid_cents: number; balance_cents: number }[];
}
interface PastVisit { id: string; startsAt: string; status: string; service: string; service_fr?: string | null; service_ar?: string | null; doctor: string }

const field = 'w-full rounded-xl border border-slate-300 px-3 py-2';

/** Patients see their upcoming visits after verifying their phone with a code, and can change the time or cancel. */
export default function ManageBookings({ clinicSlug }: { clinicSlug: string }) {
  const { t, dir, intlTag, locale } = useI18n();
  const [phone, setPhone] = useState('');
  const [token, setToken] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [step, setStep] = useState<'phone' | 'code' | 'visits'>('phone');
  const [visits, setVisits] = useState<Visit[]>([]);
  const [cutoff, setCutoff] = useState(3);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveDate, setMoveDate] = useState('');
  const [freeSlots, setFreeSlots] = useState<string[]>([]);
  const [past, setPast] = useState<PastVisit[]>([]);
  const [balance, setBalance] = useState<BalanceView | null>(null);
  const [cal, setCal] = useState<CalendarState | null>(null);

  const cleanPhone = () => normalizePhone(phone) ?? phone;

  async function loadCalendar() {
    const res = await post('/api/my-bookings', { action: 'calendar', clinic: clinicSlug, patientPhone: cleanPhone(), otpToken: token, otpCode: code });
    if (res.ok) setCal(res.j as CalendarState);
  }

  async function saveReminder() {
    if (!cal) return;
    setBusy(true); setMsg(null);
    const res = await post('/api/my-bookings', { action: 'set-reminder', minutes: cal.reminderMinutes, clinic: clinicSlug, patientPhone: cleanPhone(), otpToken: token, otpCode: code });
    setBusy(false);
    if (!res.ok) { setMsg({ kind: 'err', text: res.j.message ?? t('manage.errLoad') }); return; }
    setCal(res.j as CalendarState);
    setMsg({ kind: 'ok', text: t('manage.calSaved') });
  }

  // Patient's own balance. Positive means they owe the clinic; negative means the clinic owes them.
  async function loadBalance() {
    setBusy(true); setMsg(null);
    const res = await post('/api/my-bookings', { action: 'balance', clinic: clinicSlug, patientPhone: cleanPhone(), otpToken: token, otpCode: code });
    setBusy(false);
    if (!res.ok) { setMsg({ kind: 'err', text: res.j.message ?? t('manage.errLoad') }); return; }
    setBalance(res.j as BalanceView);
  }

  const moneyOf = (cents: number, currency: string) =>
    `${(Math.abs(cents) / 100).toLocaleString(intlTag, { maximumFractionDigits: 2 })} ${currency}`;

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
    if (!res.ok) { setMsg({ kind: 'err', text: res.j.message ?? t('manage.errCode') }); return; }
    setToken(res.j.token); setDevCode(res.j.devCode ?? null); setStep('code');
  }

  async function loadVisits(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await post('/api/my-bookings', { action: 'list', clinic: clinicSlug, patientPhone: cleanPhone(), otpToken: token, otpCode: code });
    setBusy(false);
    if (!res.ok) { setMsg({ kind: 'err', text: res.j.message ?? t('manage.errLoad') }); return; }
    setVisits(res.j.visits ?? []);
    setCutoff(res.j.cutoffHours ?? 3);
    const history = await post('/api/my-bookings', { action: 'history', clinic: clinicSlug, patientPhone: cleanPhone(), otpToken: token, otpCode: code });
    setPast(history.ok ? (history.j.visits ?? []) : []);
    await loadCalendar();
    setStep('visits');
  }

  async function cancel(id: string) {
    if (!window.confirm(t('manage.confirmCancel'))) return;
    setBusy(true); setMsg(null);
    const res = await post('/api/my-bookings', {
      action: 'cancel', clinic: clinicSlug, appointmentId: id, patientPhone: cleanPhone(), otpToken: token, otpCode: code,
    });
    setBusy(false);
    if (!res.ok) { setMsg({ kind: 'err', text: res.j.message ?? t('manage.errCancel') }); return; }
    setMsg({ kind: 'ok', text: t('manage.canceled') });
    setVisits((v) => v.filter((x) => x.id !== id));
  }

  async function loadSlots(id: string, date: string) {
    setBusy(true); setMsg(null);
    const res = await post('/api/my-bookings', {
      action: 'slots', clinic: clinicSlug, appointmentId: id, date, patientPhone: cleanPhone(), otpToken: token, otpCode: code,
    });
    setBusy(false);
    if (!res.ok) { setMsg({ kind: 'err', text: res.j.message ?? t('manage.errSlots') }); return; }
    setFreeSlots(res.j.slots ?? []);
    setMoveDate(date);
    setMovingId(id);
  }

  /** Local calendar day (YYYY-MM-DD) of an instant, as the browser sees it. */
  const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  async function moveTo(id: string, startsAt: string) {
    setBusy(true); setMsg(null);
    const res = await post('/api/my-bookings', {
      action: 'reschedule', clinic: clinicSlug, appointmentId: id, startsAt, patientPhone: cleanPhone(), otpToken: token, otpCode: code,
    });
    setBusy(false);
    if (!res.ok) { setMsg({ kind: 'err', text: res.j.message ?? t('manage.errMove') }); return; }
    setMsg({ kind: 'ok', text: t('manage.moved') });
    setVisits((v) => v.map((x) => (x.id === id ? { ...x, startsAt } : x)));
    setMovingId(null);
  }

  const timeOnly = (iso: string) =>
    new Intl.DateTimeFormat(intlTag, { timeStyle: 'short', numberingSystem: 'latn' } as Intl.DateTimeFormatOptions).format(new Date(iso));
  const when = (iso: string) =>
    new Intl.DateTimeFormat(intlTag, { dateStyle: 'medium', timeStyle: 'short', numberingSystem: 'latn' } as Intl.DateTimeFormatOptions).format(new Date(iso));

  return (
    <main dir={dir} className="mx-auto max-w-lg space-y-5 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-navy">{t('manage.title')}</h1>
        <LocaleSwitcher />
      </div>
      <p className="text-sm text-slate-500">{t('manage.intro')}</p>

      {msg && (
        <p role="status" className={`rounded-xl p-3 text-sm ${msg.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{msg.text}</p>
      )}

      {step === 'phone' && (
        <form onSubmit={sendCode} className="space-y-3">
          <label className="block space-y-1 text-sm">{t('manage.phone')}
            <input className={field} dir="ltr" inputMode="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0555 12 34 56" />
          </label>
          <button disabled={busy} className="w-full rounded-xl bg-brand py-2.5 font-medium text-white disabled:opacity-60">{t('manage.sendCode')}</button>
        </form>
      )}

      {step === 'code' && (
        <form onSubmit={loadVisits} className="space-y-3">
          <label className="block space-y-1 text-sm">{t('manage.code')}
            <input className={field} dir="ltr" inputMode="numeric" required value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          {devCode && <p className="text-xs text-slate-400">{t('manage.testCode')}: {devCode}</p>}
          <button disabled={busy} className="w-full rounded-xl bg-brand py-2.5 font-medium text-white disabled:opacity-60">{t('manage.show')}</button>
        </form>
      )}

      {step === 'visits' && (
        <section className="space-y-3">
          {visits.length === 0 && <p className="text-slate-500">{t('manage.none')}</p>}
          {visits.map((v) => (
            <div key={v.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="font-medium">{localName({ name: v.service, name_fr: v.service_fr, name_ar: v.service_ar }, locale)} · {v.doctor}</p>
              <p className="text-sm text-slate-500">{when(v.startsAt)}</p>
              {v.changeable || v.cancelable ? (
                <>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {v.changeable && (
                      <button disabled={busy} onClick={() => loadSlots(v.id, dayOf(new Date(v.startsAt)))} className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-700 disabled:opacity-60">
                        {t('manage.change')}
                      </button>
                    )}
                    {v.cancelable && (
                      <button disabled={busy} onClick={() => cancel(v.id)} className="rounded-xl border border-rose-300 px-3 py-1.5 text-sm text-rose-700 disabled:opacity-60">
                        {t('manage.cancel')}
                      </button>
                    )}
                  </div>
                  {movingId === v.id && (
                    <div className="mt-3 rounded-xl bg-slate-50 p-3">
                      <label className="mb-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">{t('manage.pickDay')}
                        <input type="date" className={field} min={dayOf(new Date())} value={moveDate} disabled={busy}
                          onChange={(e) => e.target.value && loadSlots(v.id, e.target.value)} />
                      </label>
                      <p className="mb-2 text-xs text-slate-500">{t('manage.freeTimes')}</p>
                      {freeSlots.length === 0 ? (
                        <p className="text-sm text-slate-500">{t('manage.noFree')}</p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {freeSlots.map((s) => (
                            <button key={s} disabled={busy} onClick={() => moveTo(v.id, s)} className="tabular rounded-lg border border-brand px-3 py-1.5 text-sm text-brand disabled:opacity-60">
                              {timeOnly(s)}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="mt-3 text-xs text-slate-500">{t('manage.windowNote', { hours: cutoff })}</p>
              )}
            </div>
          ))}
          {cal?.enabled && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
              <h2 className="font-semibold text-navy">{t('manage.calTitle')}</h2>
              <p className="mt-1 text-xs text-slate-500">{t('manage.calHelp')}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <select value={cal.reminderMinutes} disabled={busy}
                  onChange={(e) => setCal({ ...cal, reminderMinutes: Number(e.target.value) as ReminderMinutes })}
                  className="rounded-lg border border-slate-300 px-2 py-1.5">
                  {REMINDER_OPTIONS.map((m) => <option key={m} value={m}>{t(REMINDER_KEY[m])}</option>)}
                </select>
                <button type="button" disabled={busy} onClick={saveReminder}
                  className="rounded-xl border border-brand px-3 py-1.5 text-brand disabled:opacity-60">{t('manage.calSave')}</button>
                <a href={cal.subscribeUrl} className="rounded-xl bg-brand px-3 py-1.5 text-white">{t('manage.calSubscribe')}</a>
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-navy">{t('manage.balanceTitle')}</h2>
              <button type="button" disabled={busy} onClick={loadBalance}
                className="rounded-xl border border-brand px-3 py-1.5 text-brand disabled:opacity-60">{t('manage.balance')}</button>
            </div>
            {balance && (
              <>
                <p className="mt-3 text-base font-semibold text-navy">
                  {balance.balance_cents > 0
                    ? t('admin.pt.owesClinic', { amount: moneyOf(balance.balance_cents, balance.currency) })
                    : balance.balance_cents < 0
                      ? t('admin.pt.clinicOwes', { amount: moneyOf(balance.balance_cents, balance.currency) })
                      : t('admin.pt.settled')}
                </p>
                <p className="mt-1 text-xs text-slate-500">{t('manage.balanceHelp')}</p>
                {balance.visits.length === 0 ? (
                  <p className="mt-3 text-slate-500">{t('manage.balanceNone')}</p>
                ) : (
                  <ul className="mt-3 divide-y divide-slate-100">
                    {balance.visits.map((v) => (
                      <li key={v.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                        <span>{localName({ name: v.service, name_fr: v.service_fr, name_ar: v.service_ar }, locale)} · {v.doctor}<br /><span className="text-xs text-slate-500">{when(v.startsAt)}</span></span>
                        <span className="text-end tabular text-xs text-slate-600">
                          {t('admin.pt.colOwed')}: {moneyOf(v.owed_cents, balance.currency)}<br />
                          {t('admin.pt.colPaid')}: {moneyOf(v.paid_cents, balance.currency)}<br />
                          <span className="font-medium">{t('admin.pt.colStill')}: {moneyOf(v.balance_cents, balance.currency)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>

          <h2 className="pt-2 text-sm font-semibold text-navy">{t('manage.past')}</h2>
          {past.length === 0 && <p className="text-sm text-slate-500">{t('manage.pastNone')}</p>}
          {past.length > 0 && (
            <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white text-sm">
              {past.map((v) => (
                <li key={v.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5">
                  <span>{localName({ name: v.service, name_fr: v.service_fr, name_ar: v.service_ar }, locale)} · {v.doctor}<br /><span className="text-xs text-slate-500">{when(v.startsAt)}</span></span>
                  <span className="text-xs text-slate-600">{t(`manage.status.${v.status}` as Parameters<typeof t>[0])}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-slate-500">
            {t('manage.otherDay')} <a className="font-medium text-brand underline" href={`/book/${encodeURIComponent(clinicSlug)}`}>{t('manage.bookNew')}</a>
          </p>
        </section>
      )}
    </main>
  );
}
