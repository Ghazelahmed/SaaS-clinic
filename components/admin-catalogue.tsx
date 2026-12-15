'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { StaffSignIn } from './staff-sign-in';
import { readSession, staffFetch } from '@/lib/staff-session';
import { DAY_LABELS, fillDays, textsFromWorkingHours, type Ranges } from '@/lib/catalogue';
import { useI18n } from './i18n-provider';
import type { MessageKey } from '@/lib/i18n/messages';

interface Dept { id: string; name: string; code: string; name_fr: string | null; name_ar: string | null }
interface Doctor {
  id: string; full_name: string; room: string | null; department_id: string;
  slot_minutes: number; active: boolean; working_hours: Record<string, Ranges>; speciality: string | null;
}
interface Service {
  id: string; name: string; name_fr: string | null; name_ar: string | null; department_id: string;
  duration_minutes: number; price_cents: number; currency: string; active: boolean;
}
interface Catalogue { departments: Dept[]; doctors: Doctor[]; services: Service[]; currency: string }

type Kind = 'department' | 'doctor' | 'service';
type Save = (kind: Kind, id: string | null, values: Record<string, unknown>) => Promise<boolean>;
type Remove = (kind: Kind, id: string, label: string) => Promise<boolean>;
type Panel =
  | { kind: 'department'; item: Dept | null }
  | { kind: 'doctor'; item: Doctor | null }
  | { kind: 'service'; item: Service | null }
  | null;

const input = 'w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm';
const card = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm';
const submitBtn = 'inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60';
const quietBtn = 'rounded-xl border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50';
const deleteBtn = 'rounded-xl border border-rose-300 px-3 py-1.5 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50';

/**
 * Admin screen for departments, doctors and services. Each kind has its own list.
 * "New" opens a popup to create one; clicking a row opens its details popup to edit or delete.
 * Owners and admins only. Names can be given in French and Arabic too.
 */
export default function AdminCatalogue({ slug }: { slug: string }) {
  const { t, intlTag } = useI18n();
  const [signedIn, setSignedIn] = useState(false);
  const [checked, setChecked] = useState(false);
  const [data, setData] = useState<Catalogue | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [panel, setPanel] = useState<Panel>(null);

  useEffect(() => { setSignedIn(!!readSession()); setChecked(true); }, []);

  const load = useCallback(async () => {
    try {
      const r = await staffFetch(`/api/admin/catalogue?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' });
      if (r.status === 403) { setMsg({ kind: 'err', text: t('admin.dash.errForbidden') }); return; }
      if (!r.ok) { setMsg({ kind: 'err', text: t('admin.cg.loadErr') }); return; }
      setData((await r.json()) as Catalogue);
    } catch (e) {
      if (e instanceof Error && e.message === 'signed_out') setSignedIn(false);
      else setMsg({ kind: 'err', text: t('admin.cg.loadErr') });
    }
  }, [slug, t]);

  useEffect(() => { if (signedIn) load(); }, [signedIn, load]);

  const closePanel = useCallback(() => setPanel(null), []);

  const save: Save = async (kind, id, values) => {
    setMsg(null);
    try {
      const r = await staffFetch('/api/admin/catalogue', {
        method: id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, kind, id, values }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ kind: 'err', text: j.message ?? t('admin.set.saveFailed') }); return false; }
      setMsg({ kind: 'ok', text: t('admin.cg.saved') });
      await load();
      return true;
    } catch (e) {
      if (e instanceof Error && e.message === 'signed_out') setSignedIn(false);
      else setMsg({ kind: 'err', text: t('admin.cl.saveNet') });
      return false;
    }
  };

  const remove: Remove = async (kind, id, label) => {
    if (!window.confirm(t('admin.cg.deleteConfirm', { label }))) return false;
    setMsg(null);
    try {
      const r = await staffFetch('/api/admin/catalogue', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, kind, id }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ kind: 'err', text: j.message ?? t('admin.cg.deleteFailed') }); return false; }
      setMsg({ kind: 'ok', text: j.message ?? t('admin.cg.deleted') });
      await load();
      return true;
    } catch (e) {
      if (e instanceof Error && e.message === 'signed_out') setSignedIn(false);
      else setMsg({ kind: 'err', text: t('admin.cg.delNet') });
      return false;
    }
  };

  if (!checked) return null;
  if (!signedIn) return <StaffSignIn title={t('admin.dash.signin')} onSignedIn={() => setSignedIn(true)} />;

  const deptName = (id: string) => data?.departments.find((d) => d.id === id)?.name ?? '—';

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6 md:p-8">
      <header>
        <h1 className="text-2xl font-semibold text-navy">{t('admin.cg.title')}</h1>
        <p className="mt-1 text-sm text-slate-500">{t('admin.cg.intro')}</p>
      </header>

      {data && (
        <p className="rounded-xl bg-slate-100 p-3 text-sm text-slate-700">
          {t('admin.cg.pricesIn', { currency: data.currency })}
        </p>
      )}

      {msg && (
        <p role="status" className={`rounded-xl p-3 text-sm ${msg.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          {msg.text}
        </p>
      )}

      {!data && !msg && <p className="text-slate-500">{t('admin.shell.loading')}</p>}

      {data && (
        <>
          <ListSection
            title={t('admin.cg.hDepts')} intro={t('admin.cg.deptIntro')} newLabel={t('admin.cg.newDeptBtn')}
            onNew={() => setPanel({ kind: 'department', item: null })}
            empty={data.departments.length === 0} emptyText={t('admin.cg.listEmpty')}
          >
            {data.departments.map((d) => (
              <Row key={d.id} onOpen={() => setPanel({ kind: 'department', item: d })}
                main={d.name} side={d.code} />
            ))}
          </ListSection>

          <ListSection
            title={t('admin.cg.hDoctors')} intro={t('admin.cg.clickToEdit')} newLabel={t('admin.cg.newDoctorBtn')}
            onNew={() => setPanel({ kind: 'doctor', item: null })}
            empty={data.doctors.length === 0} emptyText={t('admin.cg.listEmpty')}
          >
            {data.doctors.map((d) => (
              <Row key={d.id} onOpen={() => setPanel({ kind: 'doctor', item: d })} inactive={!d.active}
                main={d.full_name} sub={[d.speciality, deptName(d.department_id)].filter(Boolean).join(' · ')} />
            ))}
          </ListSection>

          <ListSection
            title={t('admin.cg.hServices')} intro={t('admin.cg.clickToEdit')} newLabel={t('admin.cg.newServiceBtn')}
            onNew={() => setPanel({ kind: 'service', item: null })}
            empty={data.services.length === 0} emptyText={t('admin.cg.listEmpty')}
          >
            {data.services.map((s) => (
              <Row key={s.id} onOpen={() => setPanel({ kind: 'service', item: s })} inactive={!s.active}
                main={s.name}
                sub={`${deptName(s.department_id)} · ${s.duration_minutes} min`}
                side={`${(s.price_cents / 100).toLocaleString(intlTag, { maximumFractionDigits: 2 })} ${s.currency}`} />
            ))}
          </ListSection>
        </>
      )}

      {panel && (
        <Modal onClose={closePanel} title={panelTitle(panel, t)}>
          {panel.kind === 'department' && (
            <DepartmentForm key={panel.item?.id ?? 'new-dept'} dept={panel.item} onSave={save} onRemove={remove} onDone={closePanel} />
          )}
          {panel.kind === 'doctor' && data && (
            <DoctorForm key={panel.item?.id ?? 'new-doc'} doctor={panel.item} departments={data.departments} onSave={save} onRemove={remove} onDone={closePanel} />
          )}
          {panel.kind === 'service' && data && (
            <ServiceForm key={panel.item?.id ?? 'new-svc'} service={panel.item} departments={data.departments} currency={data.currency} onSave={save} onRemove={remove} onDone={closePanel} />
          )}
        </Modal>
      )}

      <PatientDeletion slug={slug} onResult={(text) => setMsg({ kind: 'ok', text })} onError={(text) => setMsg({ kind: 'err', text })} />
    </div>
  );
}

function panelTitle(panel: NonNullable<Panel>, t: (k: MessageKey) => string): string {
  if (panel.kind === 'department') return panel.item ? panel.item.name : t('admin.cg.newDeptBtn');
  if (panel.kind === 'doctor') return panel.item ? panel.item.full_name : t('admin.cg.newDoctorBtn');
  return panel.item ? panel.item.name : t('admin.cg.newServiceBtn');
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const { t } = useI18n();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-navy/50 p-4 md:p-10" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title}
        className="w-full max-w-3xl rounded-2xl bg-white p-5 shadow-xl md:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-navy">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t('admin.cg.close')} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ListSection({ title, intro, newLabel, onNew, empty, emptyText, children }: {
  title: string; intro: string; newLabel: string; onNew: () => void; empty: boolean; emptyText: string; children: React.ReactNode;
}) {
  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="mt-1 text-sm text-slate-500">{intro}</p>
        </div>
        <button type="button" onClick={onNew} className={submitBtn}><Plus size={16} />{newLabel}</button>
      </div>
      {empty ? (
        <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">{emptyText}</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100">{children}</ul>
      )}
    </section>
  );
}

function Row({ main, sub, side, inactive, onOpen }: {
  main: string; sub?: string; side?: string; inactive?: boolean; onOpen: () => void;
}) {
  return (
    <li>
      <button type="button" onClick={onOpen}
        className={`flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-start hover:bg-slate-50 ${inactive ? 'opacity-60' : ''}`}>
        <span className="min-w-0">
          <span className="block truncate font-medium text-navy">{main}</span>
          {sub && <span className="block truncate text-sm text-slate-500">{sub}</span>}
        </span>
        {side && <span className="shrink-0 tabular text-sm text-slate-600">{side}</span>}
      </button>
    </li>
  );
}

/** Name fields shared by departments and services. The first field is the base name, the others are optional translations. */
function NameFields({ name, setName, nameFr, setNameFr, nameAr, setNameAr }: {
  name: string; setName: (v: string) => void; nameFr: string; setNameFr: (v: string) => void; nameAr: string; setNameAr: (v: string) => void;
}) {
  const { t } = useI18n();
  // English is required. French and Arabic are optional and sit on the same row.
  return (
    <div className="grid gap-3 md:col-span-2 md:grid-cols-3">
      <label className="space-y-1 text-sm">{t('admin.cg.nameEn')}
        <input className={input} required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="space-y-1 text-sm">{t('admin.cg.frName')}
        <input className={input} value={nameFr} onChange={(e) => setNameFr(e.target.value)} />
      </label>
      <label className="space-y-1 text-sm">{t('admin.cg.arName')}
        <input className={input} dir="rtl" value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
      </label>
    </div>
  );
}

function DepartmentForm({ dept, onSave, onRemove, onDone }: {
  dept: Dept | null; onSave: Save; onRemove: Remove; onDone: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(dept?.name ?? '');
  const [nameFr, setNameFr] = useState(dept?.name_fr ?? '');
  const [nameAr, setNameAr] = useState(dept?.name_ar ?? '');
  const [code, setCode] = useState(dept?.code ?? '');
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await onSave('department', dept?.id ?? null, { name, code, name_fr: nameFr, name_ar: nameAr });
    setSaving(false);
    if (ok) onDone();
  }

  return (
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
      <NameFields name={name} setName={setName} nameFr={nameFr} setNameFr={setNameFr} nameAr={nameAr} setNameAr={setNameAr} />
      <label className="space-y-1 text-sm">{t('admin.cg.queueLetter')}
        <input className={input} required maxLength={1} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
      </label>
      <FormButtons saving={saving} isNew={!dept} saveLabel={dept ? t('admin.cg.save') : t('admin.cg.addDept')}
        onDelete={dept ? () => onRemove('department', dept.id, t('admin.cg.theDept', { name: dept.name })).then((ok) => ok && onDone()) : undefined} />
    </form>
  );
}

function DoctorForm({ doctor, departments, onSave, onRemove, onDone }: {
  doctor: Doctor | null; departments: Dept[]; onSave: Save; onRemove: Remove; onDone: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(doctor?.full_name ?? '');
  const [room, setRoom] = useState(doctor?.room ?? '');
  const [speciality, setSpeciality] = useState(doctor?.speciality ?? '');
  const [dept, setDept] = useState(doctor?.department_id ?? departments[0]?.id ?? '');
  const [slot, setSlot] = useState(String(doctor?.slot_minutes ?? 15));
  const [active, setActive] = useState(doctor?.active ?? true);
  const [hours, setHours] = useState<string[]>(textsFromWorkingHours(doctor?.working_hours));
  const [fill, setFill] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await onSave('doctor', doctor?.id ?? null, {
      full_name: name, room, speciality, department_id: dept, slot_minutes: Number(slot), active, working_hours_text: hours,
    });
    setSaving(false);
    if (ok) onDone();
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="flex justify-end">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> {t('admin.cg.active')}
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="space-y-1 text-sm">{t('admin.cg.name')}
          <input className={input} required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">{t('admin.cg.speciality')}
          <input className={input} maxLength={80} placeholder={t('admin.cg.specialityPh')} value={speciality} onChange={(e) => setSpeciality(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">{t('admin.ov.room')}
          <input className={input} value={room} onChange={(e) => setRoom(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">{t('admin.cg.dept')}
          <select className={input} value={dept} onChange={(e) => setDept(e.target.value)}>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm md:col-span-2">{t('admin.cg.slotLen')}
          <input className={input} type="number" min={5} max={60} value={slot} onChange={(e) => setSlot(e.target.value)} />
        </label>
      </div>

      <fieldset className="rounded-xl border border-slate-200 p-4">
        <legend className="px-1 text-sm font-medium text-slate-700">{t('admin.cg.hoursValue')}</legend>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 space-y-1 text-sm">{t('admin.cg.hoursFill')}
            <input className={input} placeholder={t('admin.cg.hoursFillPh')} value={fill} onChange={(e) => setFill(e.target.value)} />
          </label>
          <button type="button" disabled={!fill.trim()} className={quietBtn}
            onClick={() => setHours((h) => fillDays(h, fill.trim(), [0, 1, 2, 3, 4, 5, 6]))}>
            {t('admin.cg.applyAll')}
          </button>
          <button type="button" disabled={!fill.trim()} className={quietBtn}
            onClick={() => setHours((h) => fillDays(h, fill.trim(), [1, 2, 3, 4, 5]))}>
            {t('admin.cg.applyWeekdays')}
          </button>
        </div>
        <div className="mt-4 grid gap-2 md:grid-cols-2">
          {DAY_LABELS.map((_label, d) => (
            <label key={d} className="flex items-center gap-3 text-sm">
              <span className="w-24 shrink-0 text-slate-600">{t(`admin.day.${d}` as MessageKey)}</span>
              <input
                className={input}
                placeholder={t('admin.cg.closedPh')}
                value={hours[d] ?? ''}
                onChange={(e) => setHours((h) => h.map((x, i) => (i === d ? e.target.value : x)))}
              />
            </label>
          ))}
        </div>
      </fieldset>

      <FormButtons saving={saving} isNew={!doctor}
        saveLabel={doctor ? t('admin.cg.saveDoctor') : t('admin.cg.addDoctorBtn')}
        onDelete={doctor ? () => onRemove('doctor', doctor.id, doctor.full_name).then((ok) => ok && onDone()) : undefined} />
    </form>
  );
}

function ServiceForm({ service, departments, currency, onSave, onRemove, onDone }: {
  service: Service | null; departments: Dept[]; currency: string; onSave: Save; onRemove: Remove; onDone: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(service?.name ?? '');
  const [nameFr, setNameFr] = useState(service?.name_fr ?? '');
  const [nameAr, setNameAr] = useState(service?.name_ar ?? '');
  const [dept, setDept] = useState(service?.department_id ?? departments[0]?.id ?? '');
  const [duration, setDuration] = useState(String(service?.duration_minutes ?? 30));
  const [price, setPrice] = useState(service ? String(service.price_cents / 100) : '0');
  const [active, setActive] = useState(service?.active ?? true);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await onSave('service', service?.id ?? null, {
      name, name_fr: nameFr, name_ar: nameAr, department_id: dept, duration_minutes: Number(duration), price: Number(price), active,
    });
    setSaving(false);
    if (ok) onDone();
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="flex justify-end">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> {t('admin.cg.active')}
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <NameFields name={name} setName={setName} nameFr={nameFr} setNameFr={setNameFr} nameAr={nameAr} setNameAr={setNameAr} />
        <label className="space-y-1 text-sm">{t('admin.cg.dept')}
          <select className={input} value={dept} onChange={(e) => setDept(e.target.value)}>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm">{t('admin.cg.duration')}
          <input className={input} type="number" min={5} max={480} value={duration} onChange={(e) => setDuration(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">{t('admin.cg.priceLbl', { currency })}
          <input className={input} type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
      </div>
      <FormButtons saving={saving} isNew={!service}
        saveLabel={service ? t('admin.cg.saveService') : t('admin.cg.addServiceBtn')}
        onDelete={service ? () => onRemove('service', service.id, service.name).then((ok) => ok && onDone()) : undefined} />
    </form>
  );
}

function FormButtons({ saving, saveLabel, onDelete }: {
  saving: boolean; isNew: boolean; saveLabel: string; onDelete?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap gap-2">
      <button disabled={saving} className={submitBtn}>{saving ? t('admin.cg.saving') : saveLabel}</button>
      {onDelete && <button type="button" className={deleteBtn} onClick={onDelete}>{t('admin.cg.delete')}</button>}
    </div>
  );
}

/** Removes one patient's personal data at this clinic. Owners and admins only. Refused while visits are upcoming. */
function PatientDeletion({ slug, onResult, onError }: {
  slug: string; onResult: (text: string) => void; onError: (text: string) => void;
}) {
  const { t } = useI18n();
  const [phone, setPhone] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await staffFetch('/api/admin/patients/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, phone, confirm }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { onError(j.message ?? t('admin.cg.delDataErr')); return; }
      onResult(t('admin.cg.delDataOk', { visits: j.appointments, waitlist: j.waitlist, logs: j.logs }));
      setPhone(''); setConfirm('');
    } catch {
      onError(t('admin.cg.delDataNet'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={card}>
      <h2 className="text-lg font-semibold">{t('admin.cg.delDataTitle')}</h2>
      <p className="mt-1 text-sm text-slate-500">{t('admin.cg.delDataIntro')}</p>
      <form onSubmit={submit} className="mt-3 grid gap-3 md:grid-cols-3">
        <label className="space-y-1 text-sm">{t('admin.cg.patientPhone')}
          <input className={input} required inputMode="tel" placeholder={t('admin.cg.phonePh')} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">{t('admin.cg.typeDelete')}
          <input className={input} required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        <div className="flex items-end">
          <button disabled={busy || confirm !== 'DELETE'} className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            {busy ? t('admin.cg.deleting') : t('admin.cg.delDataBtn')}
          </button>
        </div>
      </form>
    </section>
  );
}
