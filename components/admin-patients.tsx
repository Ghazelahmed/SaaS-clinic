'use client';

import { useEffect, useMemo, useState } from 'react';
import { StaffSignIn } from './staff-sign-in';
import { readSession, staffFetch } from '@/lib/staff-session';
import { useI18n } from './i18n-provider';
import type { MessageKey } from '@/lib/i18n/messages';

interface Visit {
  id: string; starts_at: string; doctor: string; department: string; service: string; status: string;
  owed_cents: number; paid_cents: number; balance_cents: number; other_doctors: string[];
}
interface Patient {
  phone: string; name: string; visits: number; owed_cents: number; paid_cents: number; balance_cents: number; history: Visit[];
}

const input = 'rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm';
const card = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm';

type Filter = 'all' | 'owes' | 'owed';

/** Patient history with payments and balances. Owners and admins only. A positive balance means the patient owes the clinic. */
export default function AdminPatients({ slug }: { slug: string }) {
  const { t, intlTag } = useI18n();
  const [signedIn, setSignedIn] = useState(false);
  const [checked, setChecked] = useState(false);
  const [patients, setPatients] = useState<Patient[] | null>(null);
  const [currency, setCurrency] = useState('DZD');
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => { setSignedIn(!!readSession()); setChecked(true); }, []);

  useEffect(() => {
    if (!signedIn) return;
    (async () => {
      try {
        const r = await staffFetch(`/api/admin/patients?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' });
        if (r.status === 403) { setErr(t('admin.dash.errForbidden')); return; }
        if (!r.ok) { setErr(t('admin.pt.loadErr')); return; }
        const j = await r.json();
        setPatients(j.patients as Patient[]);
        setCurrency(j.currency ?? 'DZD');
      } catch (e) {
        if (e instanceof Error && e.message === 'signed_out') setSignedIn(false);
        else setErr(t('admin.pt.loadErr'));
      }
    })();
  }, [signedIn, slug, t]);

  const money = (cents: number) => `${(cents / 100).toLocaleString(intlTag, { maximumFractionDigits: 2 })} ${currency}`;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (patients ?? []).filter((p) => {
      if (filter === 'owes' && p.balance_cents <= 0) return false;
      if (filter === 'owed' && p.balance_cents >= 0) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.phone.includes(q);
    });
  }, [patients, query, filter]);

  const current = patients?.find((p) => p.phone === selected) ?? null;

  if (!checked) return null;
  if (!signedIn) return <StaffSignIn title={t('admin.dash.signin')} onSignedIn={() => setSignedIn(true)} />;

  const balanceText = (cents: number) =>
    cents > 0 ? t('admin.pt.owesClinic', { amount: money(cents) })
      : cents < 0 ? t('admin.pt.clinicOwes', { amount: money(-cents) })
      : t('admin.pt.settled');

  const balanceTone = (cents: number) =>
    cents > 0 ? 'text-amber-700' : cents < 0 ? 'text-emerald-700' : 'text-slate-500';

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6 md:p-8">
      <header>
        <h1 className="text-2xl font-semibold text-navy">{t('admin.pt.title')}</h1>
        <p className="mt-1 text-sm text-slate-500">{t('admin.pt.intro')}</p>
      </header>

      {err && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{err}</p>}
      {!patients && !err && <p className="text-slate-500">{t('admin.shell.loading')}</p>}

      {patients && (
        <>
          <section className={card}>
            <div className="flex flex-wrap items-center gap-2">
              <input className={`${input} min-w-0 flex-1`} placeholder={t('admin.pt.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
              <select className={input} value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
                <option value="all">{t('admin.pt.filterAll')}</option>
                <option value="owes">{t('admin.pt.filterOwes')}</option>
                <option value="owed">{t('admin.pt.filterOwed')}</option>
              </select>
            </div>
            <p className="mt-2 text-xs text-slate-500">{t('admin.pt.balanceNote')}</p>

            {shown.length === 0 ? (
              <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">{t('admin.pt.none')}</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[40rem] text-sm">
                  <thead>
                    <tr className="text-start text-xs uppercase tracking-wide text-slate-500">
                      <th className="py-1.5 text-start">{t('admin.pt.colName')}</th>
                      <th className="text-end">{t('admin.pt.colVisits')}</th>
                      <th className="text-end">{t('admin.pt.colBilled')}</th>
                      <th className="text-end">{t('admin.pt.colPaid')}</th>
                      <th className="text-end">{t('admin.pt.colBalance')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((p) => (
                      <tr key={p.phone} onClick={() => setSelected(p.phone)}
                        className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${selected === p.phone ? 'bg-brand-soft' : ''}`}>
                        <td className="py-2">
                          <span className="block font-medium text-navy">{p.name}</span>
                          <span dir="ltr" className="block text-xs text-slate-500">{p.phone}</span>
                        </td>
                        <td className="text-end tabular">{p.visits}</td>
                        <td className="text-end tabular">{money(p.owed_cents)}</td>
                        <td className="text-end tabular">{money(p.paid_cents)}</td>
                        <td className={`text-end tabular font-medium ${balanceTone(p.balance_cents)}`}>{balanceText(p.balance_cents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={card}>
            {!current ? (
              <p className="text-sm text-slate-500">{t('admin.pt.pick')}</p>
            ) : (
              <>
                <h2 className="text-lg font-semibold">{t('admin.pt.detailTitle', { name: current.name })}</h2>
                <p className={`mt-1 text-sm font-medium ${balanceTone(current.balance_cents)}`}>{balanceText(current.balance_cents)}</p>
                {current.history.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500">{t('admin.pt.noVisits')}</p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[48rem] text-sm">
                      <thead>
                        <tr className="text-start text-xs uppercase tracking-wide text-slate-500">
                          <th className="py-1.5 text-start">{t('admin.pt.colDate')}</th>
                          <th className="text-start">{t('admin.pt.colDoctor')}</th>
                          <th className="text-start">{t('admin.pt.colService')}</th>
                          <th className="text-start">{t('admin.pt.colStatus')}</th>
                          <th className="text-end">{t('admin.pt.colOwed')}</th>
                          <th className="text-end">{t('admin.pt.colPaid')}</th>
                          <th className="text-end">{t('admin.pt.colStill')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {current.history.map((v) => (
                          <tr key={v.id} className="border-t border-slate-100 align-top">
                            <td className="py-2 tabular">{new Date(v.starts_at).toLocaleString(intlTag, { dateStyle: 'medium', timeStyle: 'short', numberingSystem: 'latn' })}</td>
                            <td>
                              {v.doctor}
                              <span className="block text-xs text-slate-500">
                                {v.other_doctors.length > 0
                                  ? t('admin.pt.otherDoctors', { doctors: v.other_doctors.join(', ') })
                                  : t('admin.pt.noOther')}
                              </span>
                            </td>
                            <td>{v.service}<span className="block text-xs text-slate-500">{v.department}</span></td>
                            <td>{t(`admin.status.${v.status}` as MessageKey)}</td>
                            <td className="text-end tabular">{money(v.owed_cents)}</td>
                            <td className="text-end tabular">{money(v.paid_cents)}</td>
                            <td className={`text-end tabular font-medium ${balanceTone(v.balance_cents)}`}>{balanceText(v.balance_cents)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
