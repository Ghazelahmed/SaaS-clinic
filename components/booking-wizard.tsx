'use client';
import { normalizePhone } from '@/lib/phone';

import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Clock, Download, Loader2, ShieldCheck, Stethoscope, X } from 'lucide-react';
import { buildIcs } from '@/lib/ics';
import { DEFAULT_SETTINGS } from '@/lib/settings';
import type { MessageKey } from '@/lib/i18n/messages';
import LocaleSwitcher from './locale-switcher';
import { localName } from '@/lib/localized';
import { useI18n } from './i18n-provider';
import { REMINDER_KEY, REMINDER_OPTIONS, type ReminderMinutes } from '@/lib/calendar-reminders';

interface Catalogue {
  booking: { showPrices: boolean;
    calendarReminders?: boolean; showDuration: boolean; showDoctorRoom: boolean; showNotes: boolean; minLeadMinutes: number; maxDaysAhead: number };
  clinic: { id: string; slug: string; name: string; timezone: string; phone: string | null };
  departments: { id: string; name: string; name_fr?: string | null; name_ar?: string | null; code: string }[];
  doctors: { id: string; department_id: string; full_name: string; room: string | null; slot_minutes: number }[];
  services: { id: string; department_id: string; name: string; name_fr?: string | null; name_ar?: string | null; duration_minutes: number; price_cents: number; currency: string }[];
}

interface Slot { startsAt: string; endsAt: string; label: string }

interface Booked {
  appointmentId: string;
  startsAt: string;
  endsAt: string;
  doctorName: string;
  serviceName: string;
  timezone: string;
}

const COUNTRY_CODES = [
  { code: '+213', label: 'Algeria' },
  { code: '+33', label: 'France' },
  { code: '+216', label: 'Tunisia' },
  { code: '+212', label: 'Morocco' },
  { code: '+1', label: 'Canada / US' },
];

function todayIn(tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export default function BookingWizard({ slug }: { slug: string }) {
  const { t, intlTag, dir, locale } = useI18n();

  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const [departmentId, setDepartmentId] = useState<string | null>(null);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [doctorId, setDoctorId] = useState<string | null>(null);
  const [date, setDate] = useState<string>('');
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [name, setName] = useState('');
  const [country, setCountry] = useState(COUNTRY_CODES[0].code);
  const [nationalNumber, setNationalNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [otp, setOtp] = useState<{ token: string; devCode?: string } | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Booked | null>(null);
  const [icsUrl, setIcsUrl] = useState<string | null>(null);
  const [reminder, setReminder] = useState<ReminderMinutes>(60);

  const phone = useMemo(() => country + nationalNumber.replace(/\D/g, '').replace(/^0+/, ''), [country, nationalNumber]);

  const money = (cents: number, currency: string) =>
    new Intl.NumberFormat(intlTag, { style: 'currency', currency, numberingSystem: 'latn' } as Intl.NumberFormatOptions).format(cents / 100);

  const fmtWhen = (iso: string, tz: string) =>
    new Date(iso).toLocaleString(intlTag, {
      timeZone: tz, weekday: 'long', day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false,
      numberingSystem: 'latn',
    } as Intl.DateTimeFormatOptions);

  useEffect(() => {
    fetch(`/api/catalogue?clinic=${encodeURIComponent(slug)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error('unavailable');
        return r.json();
      })
      .then((data: Catalogue) => {
        // Older responses may lack the booking block: fall back to defaults instead of crashing.
        setCatalogue({ ...data, booking: data.booking ?? DEFAULT_SETTINGS.booking });
        setDate(todayIn(data.clinic.timezone));
      })
      .catch(() => setLoadFailed(true));
    // Load once per clinic. Translated error text is shown from the same key set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const servicesForDept = useMemo(
    () => catalogue?.services.filter((s) => s.department_id === departmentId) ?? [],
    [catalogue, departmentId],
  );
  const doctorsForDept = useMemo(
    () => catalogue?.doctors.filter((d) => d.department_id === departmentId) ?? [],
    [catalogue, departmentId],
  );
  const service = catalogue?.services.find((s) => s.id === serviceId) ?? null;
  const doctor = catalogue?.doctors.find((d) => d.id === doctorId) ?? null;

  useEffect(() => {
    if (!catalogue || !doctorId || !serviceId || !date) return;
    setSlotsLoading(true);
    setStartsAt(null);
    const qs = new URLSearchParams({ clinic: slug, doctorId, serviceId, date });
    fetch(`/api/slots?${qs}`)
      .then((r) => r.json())
      .then((d) => setSlots(d.slots ?? []))
      .catch(() => setSlots([]))
      .finally(() => setSlotsLoading(false));
  }, [catalogue, slug, doctorId, serviceId, date, refreshKey]);

  // The calendar file is rebuilt whenever the reminder choice changes.
  useEffect(() => {
    if (!result) return;
    const url = URL.createObjectURL(new Blob([buildIcs({
      uid: result.appointmentId,
      startsAt: result.startsAt,
      endsAt: result.endsAt,
      summary: t('booking.with', { service: result.serviceName, doctor: result.doctorName }),
      location: catalogue?.clinic.name,
      alarmText: t('booking.calendarAlarm'),
      alarms: [reminder],
    })], { type: 'text/calendar' }));
    setIcsUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [result, reminder, catalogue, t]);

  async function requestCode() {
    setFormError(null);
    if (name.trim().length < 2) return setFormError(t('booking.errName'));
    if (!normalizePhone(phone)) return setFormError(t('booking.errPhone'));
    setBusy(true);
    try {
      const r = await fetch('/api/otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, locale }) });
      const d = await r.json();
      if (!r.ok) throw new Error('otp');
      setOtp({ token: d.token, devCode: d.devCode });
      setOtpInput('');
    } catch {
      setFormError(t('booking.errGeneric'));
    } finally {
      setBusy(false);
    }
  }

  async function verifyAndBook() {
    if (!otp || !catalogue || !doctorId || !serviceId || !startsAt) return;
    setFormError(null);
    setBusy(true);
    try {
      const r = await fetch('/api/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clinic: slug, doctorId, serviceId, date, startsAt,
          patientName: name.trim(), patientPhone: phone, notes, otpToken: otp.token, otpCode: otpInput, locale,
        }),
      });
      const d = await r.json();
      if (!r.ok) {
        // Map server error codes to translated text. Server messages stay in English for logs.
        if (d.error === 'slot_taken' || d.error === 'slot_unavailable') {
          setOtp(null);
          setStep(2);
          setStartsAt(null);
          setSlots(null);
          setRefreshKey((k) => k + 1);
          setFormError(t('booking.errSlot'));
          return;
        }
        if (d.error === 'otp_invalid') {
          setFormError(t('booking.errOtp'));
          return;
        }
        throw new Error('booking');
      }
      const next: Booked = {
        appointmentId: d.appointmentId, startsAt: d.startsAt, endsAt: d.endsAt,
        doctorName: d.doctorName, serviceName: d.serviceName, timezone: d.timezone,
      };
      setResult(next);
      setOtp(null);
      setStep(4);
    } catch {
      setFormError(t('booking.errGeneric'));
    } finally {
      setBusy(false);
    }
  }

  if (loadFailed) {
    return (
      <main dir={dir} className="mx-auto max-w-xl p-8">
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-700 shadow-sm">{t('booking.unavailable')}</p>
      </main>
    );
  }
  if (!catalogue) {
    return <main dir={dir} className="p-8 text-slate-500"><Loader2 className="inline animate-spin" size={18} /> {t('booking.loading')}</main>;
  }

  const steps: MessageKey[] = ['booking.step.service', 'booking.step.time', 'booking.step.details', 'booking.step.done'];

  return (
    <main dir={dir} className="mx-auto max-w-3xl px-4 py-8">
      <header className="mb-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-brand text-white shadow-sm">
            <Stethoscope size={22} />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{catalogue.clinic.name}</h1>
            <p className="text-sm text-slate-500">{t('booking.subtitle')}</p>
          </div>
        </div>
        <LocaleSwitcher />
      </header>

      <ol className="mb-6 flex gap-2 text-xs font-medium text-slate-500">
        {steps.map((key, i) => {
          const n = i + 1;
          const active = step === n;
          const done = step > n;
          return (
            <li key={key} className={`flex-1 rounded-full border px-3 py-1.5 text-center ${active ? 'border-brand bg-brand-soft text-brand' : done ? 'border-confirmed/40 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-white'}`}>
              {done ? <Check className="me-1 inline" size={12} /> : null}{t(key)}
            </li>
          );
        })}
      </ol>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(15,23,42,0.12)]">
        {step === 1 && (
          <div className="space-y-6">
            <div>
              <h2 className="mb-3 text-sm font-semibold text-slate-700">{t('booking.department')}</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                {catalogue.departments.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => { setDepartmentId(d.id); setServiceId(null); setDoctorId(null); setSlots(null); }}
                    className={`rounded-xl border p-4 text-start transition ${departmentId === d.id ? 'border-brand bg-brand-soft' : 'border-slate-200 hover:border-brand/50'}`}
                  >
                    <span className="block font-medium">{localName(d, locale)}</span>
                  </button>
                ))}
              </div>
            </div>

            {departmentId && (
              <div>
                <h2 className="mb-3 text-sm font-semibold text-slate-700">{t('booking.service')}</h2>
                <div className="grid gap-3">
                  {servicesForDept.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => { setServiceId(s.id); setDoctorId(null); setSlots(null); }}
                      className={`flex items-center justify-between rounded-xl border p-4 text-start transition ${serviceId === s.id ? 'border-brand bg-brand-soft' : 'border-slate-200 hover:border-brand/50'}`}
                    >
                      <span>
                        <span className="block font-medium">{localName(s, locale)}</span>
                        {catalogue.booking.showDuration && <span className="tabular text-sm text-slate-500"><Clock className="me-1 inline" size={13} />{t('booking.minutes', { n: s.duration_minutes })}</span>}
                      </span>
                      {catalogue.booking.showPrices && <span className="tabular font-semibold text-slate-800">{money(s.price_cents, s.currency)}</span>}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button disabled={!serviceId} onClick={() => setStep(2)} className="inline-flex items-center gap-1 rounded-xl bg-brand px-5 py-2.5 font-medium text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-40">
                {t('booking.continue')} {dir === 'rtl' ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <h2 className="mb-2 text-sm font-semibold text-slate-700">{t('booking.doctor')}</h2>
                <div className="grid gap-2">
                  {doctorsForDept.map((d) => (
                    <button
                      key={d.id}
                      onClick={() => { setDoctorId(d.id); setSlots(null); }}
                      className={`rounded-xl border p-3 text-start ${doctorId === d.id ? 'border-brand bg-brand-soft' : 'border-slate-200 hover:border-brand/50'}`}
                    >
                      <span className="block font-medium">{d.full_name}</span>
                      {catalogue.booking.showDoctorRoom && <span className="text-xs text-slate-500">{d.room ?? ''}</span>}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <h2 className="mb-2 text-sm font-semibold text-slate-700">{t('booking.date')}</h2>
                <input
                  type="date"
                  value={date}
                  min={todayIn(catalogue.clinic.timezone)}
                  max={addDays(todayIn(catalogue.clinic.timezone), catalogue.booking.maxDaysAhead)}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                />
              </div>
            </div>

            {doctorId && (
              <div>
                <h2 className="mb-2 text-sm font-semibold text-slate-700">{t('booking.availableTimes')}</h2>
                {slotsLoading && <p className="text-sm text-slate-500"><Loader2 className="inline animate-spin" size={14} /> {t('booking.checking')}</p>}
                {!slotsLoading && slots && slots.length === 0 && (
                  <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800"><p>{t('booking.noSlots')}</p><a href={`/waitlist/${encodeURIComponent(slug)}`} className="inline-block font-medium text-brand underline">{t('booking.joinWaitlist')}</a></div>
                )}
                {!slotsLoading && slots && slots.length > 0 && (
                  <div className="tabular grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {slots.map((s) => (
                      <button
                        key={s.startsAt}
                        onClick={() => setStartsAt(s.startsAt)}
                        className={`rounded-lg border px-2 py-2 text-sm font-medium ${startsAt === s.startsAt ? 'border-brand bg-brand text-white' : 'border-slate-200 hover:border-brand/60'}`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {formError && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{formError}</p>}

            <div className="flex justify-between">
              <button onClick={() => setStep(1)} className="inline-flex items-center gap-1 rounded-xl px-4 py-2.5 text-slate-600 hover:bg-slate-100">
                {dir === 'rtl' ? <ChevronRight size={16} /> : <ChevronLeft size={16} />} {t('booking.back')}
              </button>
              <button disabled={!startsAt} onClick={() => setStep(3)} className="inline-flex items-center gap-1 rounded-xl bg-brand px-5 py-2.5 font-medium text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-40">
                {t('booking.continue')} {dir === 'rtl' ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div className="rounded-xl bg-slate-50 p-4 text-sm">
              <p className="font-medium">{t('booking.with', { service: service ? localName(service, locale) : '', doctor: doctor?.full_name ?? '' })}</p>
              <p className="tabular text-slate-600">{startsAt && fmtWhen(startsAt, catalogue.clinic.timezone)}</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-slate-700">{t('booking.fullName')}</span>
                <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20" />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-slate-700">{t('booking.phone')}</span>
                <div className="flex gap-2">
                  <select dir="ltr" value={country} onChange={(e) => setCountry(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-2 py-2.5">
                    {COUNTRY_CODES.map((c) => <option key={c.code} value={c.code}>{c.code} {c.label}</option>)}
                  </select>
                  <input dir="ltr" inputMode="tel" value={nationalNumber} onChange={(e) => setNationalNumber(e.target.value)} placeholder="550 000 000" className="tabular w-full rounded-xl border border-slate-200 px-3 py-2.5 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20" />
                </div>
              </label>
            </div>

            {catalogue.booking.showNotes && (
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-slate-700">{t('booking.notes')}</span>
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={500} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20" />
              </label>
            )}

            {formError && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{formError}</p>}

            <div className="flex justify-between">
              <button onClick={() => setStep(2)} className="inline-flex items-center gap-1 rounded-xl px-4 py-2.5 text-slate-600 hover:bg-slate-100">
                {dir === 'rtl' ? <ChevronRight size={16} /> : <ChevronLeft size={16} />} {t('booking.back')}
              </button>
              <button disabled={busy} onClick={requestCode} className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 font-medium text-white shadow-sm disabled:opacity-60">
                {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />} {t('booking.sendCode')}
              </button>
            </div>
          </div>
        )}

        {step === 4 && result && (
          <div className="space-y-5 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-100 text-emerald-600">
              <Check size={28} />
            </div>
            <div>
              <h2 className="text-lg font-semibold">{t('booking.confirmed')}</h2>
              <p className="text-slate-600">{t('booking.with', { service: result.serviceName, doctor: result.doctorName })}</p>
              <p className="tabular font-medium">{fmtWhen(result.startsAt, result.timezone)}</p>
              <p className="mt-2 text-sm text-slate-500">{t('booking.confirmationNote')}</p>
            </div>
            {catalogue?.booking.calendarReminders !== false && (
              <div className="flex flex-col items-center gap-3">
                <label className="flex flex-wrap items-center justify-center gap-2 text-sm text-slate-600">{t('booking.remind')}
                  <select value={reminder} onChange={(e) => setReminder(Number(e.target.value) as ReminderMinutes)}
                    className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
                    {REMINDER_OPTIONS.map((m) => <option key={m} value={m}>{t(REMINDER_KEY[m])}</option>)}
                  </select>
                </label>
                <a href={icsUrl ?? '#'} download={`appointment-${result.appointmentId.slice(0, 8)}.ics`} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 font-medium hover:bg-slate-50">
                  <Download size={16} /> {t('booking.addCalendar')}
                </a>
              </div>
            )}
          </div>
        )}
      </section>

      {otp && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4 backdrop-blur-sm">
          <div dir={dir} className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h3 className="font-semibold">{t('booking.enterCode')}</h3>
                <p className="text-sm text-slate-500">{t('booking.codeSent', { phone })}</p>
              </div>
              <button onClick={() => setOtp(null)} aria-label={t('booking.close')} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
            </div>
            {otp.devCode && (
              <p className="mb-3 rounded-lg bg-amber-50 p-2 text-center text-xs text-amber-800">{t('booking.simulatedCode', { code: otp.devCode })}</p>
            )}
            <input
              inputMode="numeric"
              maxLength={4}
              dir="ltr"
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className="tabular w-full rounded-xl border border-slate-200 py-3 text-center text-2xl tracking-[0.5em] focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
              placeholder="0000"
            />
            {formError && <p className="mt-3 text-sm text-rose-700">{formError}</p>}
            <button disabled={otpInput.length !== 4 || busy} onClick={verifyAndBook} className="mt-4 w-full rounded-xl bg-brand py-2.5 font-medium text-white disabled:opacity-40">
              {busy ? t('booking.booking') : t('booking.verify')}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
