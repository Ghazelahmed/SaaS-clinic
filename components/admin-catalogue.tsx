'use client';

import { useCallback, useEffect, useState } from 'react';
import { StaffSignIn } from './staff-sign-in';
import { readSession, staffFetch } from '@/lib/staff-session';
import { DAY_LABELS, textsFromWorkingHours, type Ranges } from '@/lib/catalogue';

interface Dept { id: string; name: string; code: string }
interface Doctor {
  id: string; full_name: string; room: string | null; department_id: string;
  slot_minutes: number; active: boolean; working_hours: Record<string, Ranges>; speciality: string | null;
}
interface Service {
  id: string; name: string; department_id: string; duration_minutes: number;
  price_cents: number; currency: string; active: boolean;
}
interface Catalogue { departments: Dept[]; doctors: Doctor[]; services: Service[] }

type Kind = 'department' | 'doctor' | 'service';
type Save = (kind: Kind, id: string | null, values: Record<string, unknown>) => Promise<boolean>;
type Remove = (kind: Kind, id: string, label: string) => Promise<boolean>;

const input = 'w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm';
const card = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm';
const submitBtn = 'rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60';
const deleteBtn = 'rounded-xl border border-rose-300 px-3 py-1.5 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50';

/** Admin screen for departments, doctors, services and working hours. Owners and admins only. English only for now. */
export default function AdminCatalogue({ slug }: { slug: string }) {
  const [signedIn, setSignedIn] = useState(false);
  const [checked, setChecked] = useState(false);
  const [data, setData] = useState<Catalogue | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => { setSignedIn(!!readSession()); setChecked(true); }, []);

  const load = useCallback(async () => {
    try {
      const r = await staffFetch(`/api/admin/catalogue?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' });
      if (r.status === 403) { setMsg({ kind: 'err', text: 'This account is not an owner or admin of this clinic.' }); return; }
      if (!r.ok) { setMsg({ kind: 'err', text: 'Could not load the catalogue.' }); return; }
      setData((await r.json()) as Catalogue);
    } catch (e) {
      if (e instanceof Error && e.message === 'signed_out') setSignedIn(false);
      else setMsg({ kind: 'err', text: 'Could not load the catalogue.' });
    }
  }, [slug]);

  useEffect(() => { if (signedIn) load(); }, [signedIn, load]);

  const save: Save = async (kind, id, values) => {
    setMsg(null);
    try {
      const r = await staffFetch('/api/admin/catalogue', {
        method: id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, kind, id, values }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ kind: 'err', text: j.message ?? 'Save failed' }); return false; }
      setMsg({ kind: 'ok', text: 'Saved' });
      await load();
      return true;
    } catch (e) {
      if (e instanceof Error && e.message === 'signed_out') setSignedIn(false);
      else setMsg({ kind: 'err', text: 'Save failed. Check your connection and try again.' });
      return false;
    }
  };

  const remove: Remove = async (kind, id, label) => {
    if (!window.confirm(`Delete ${label}? If it has visits, it is deactivated instead so the history is kept.`)) return false;
    setMsg(null);
    try {
      const r = await staffFetch('/api/admin/catalogue', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, kind, id }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ kind: 'err', text: j.message ?? 'Delete failed' }); return false; }
      setMsg({ kind: 'ok', text: j.message ?? 'Deleted' });
      await load();
      return true;
    } catch (e) {
      if (e instanceof Error && e.message === 'signed_out') setSignedIn(false);
      else setMsg({ kind: 'err', text: 'Delete failed. Check your connection and try again.' });
      return false;
    }
  };

  if (!checked) return null;
  if (!signedIn) return <StaffSignIn title="Admin sign-in" onSignedIn={() => setSignedIn(true)} />;

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6 md:p-8">
      <header>
        <p className="text-xs uppercase tracking-[0.2em] text-brand">Admin</p>
        <h1 className="text-2xl font-semibold text-navy">Departments, doctors, services and working hours</h1>
        <p className="mt-1 text-sm text-slate-500">
          Hours use 24-hour time, for example 09:00-13:00, 14:00-18:00. Leave a day empty when the doctor does not work.
          Changes apply to new bookings straight away.
        </p>
      </header>

      {msg && (
        <p role="status" className={`rounded-xl p-3 text-sm ${msg.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          {msg.text}
        </p>
      )}

      {!data && !msg && <p className="text-slate-500">Loading…</p>}

      {data && (
        <>
          <section className="space-y-4">
            <h2 className="text-lg font-semibold">Departments and categories</h2>
            <p className="text-sm text-slate-500">
              A department groups doctors and services, for example Dentistry or Cardiology. The letter is used as the prefix of queue numbers (D-014).
            </p>
            {data.departments.map((d) => (
              <DepartmentRow key={d.id} dept={d} onSave={save} onRemove={remove} />
            ))}
            <DepartmentRow dept={null} onSave={save} onRemove={remove} />
          </section>

          <section className="space-y-4">
            <h2 className="text-lg font-semibold">Doctors</h2>
            {data.doctors.map((d) => (
              <DoctorCard key={d.id} doctor={d} departments={data.departments} onSave={save} onRemove={remove} />
            ))}
            <DoctorCard doctor={null} departments={data.departments} onSave={save} onRemove={remove} />
          </section>

          <section className="space-y-4">
            <h2 className="text-lg font-semibold">Services</h2>
            {data.services.map((s) => (
              <ServiceCard key={s.id} service={s} departments={data.departments} onSave={save} onRemove={remove} />
            ))}
            <ServiceCard service={null} departments={data.departments} onSave={save} onRemove={remove} />
          </section>
        </>
      )}

      <PatientDeletion slug={slug} onResult={(text) => setMsg({ kind: 'ok', text })} onError={(text) => setMsg({ kind: 'err', text })} />
    </div>
  );
}

function DepartmentRow({ dept, onSave, onRemove }: { dept: Dept | null; onSave: Save; onRemove: Remove }) {
  const [name, setName] = useState(dept?.name ?? '');
  const [code, setCode] = useState(dept?.code ?? '');
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await onSave('department', dept?.id ?? null, { name, code });
    setSaving(false);
    if (ok && !dept) { setName(''); setCode(''); }
  }

  return (
    <form onSubmit={submit} className={card + ' grid items-end gap-3 md:grid-cols-[1fr_8rem_auto_auto]'}>
      <label className="space-y-1 text-sm">{dept ? 'Department' : 'New department'}
        <input className={input} required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="space-y-1 text-sm">Queue letter
        <input className={input} required maxLength={1} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
      </label>
      <button disabled={saving} className={submitBtn}>{saving ? 'Saving…' : dept ? 'Save' : 'Add department'}</button>
      {dept && (
        <button type="button" className={deleteBtn} onClick={() => onRemove('department', dept.id, `the department ${dept.name}`)}>Delete</button>
      )}
    </form>
  );
}

function DoctorCard({ doctor, departments, onSave, onRemove }: {
  doctor: Doctor | null; departments: Dept[]; onSave: Save; onRemove: Remove;
}) {
  const [name, setName] = useState(doctor?.full_name ?? '');
  const [room, setRoom] = useState(doctor?.room ?? '');
  const [speciality, setSpeciality] = useState(doctor?.speciality ?? '');
  const [dept, setDept] = useState(doctor?.department_id ?? departments[0]?.id ?? '');
  const [slot, setSlot] = useState(String(doctor?.slot_minutes ?? 15));
  const [active, setActive] = useState(doctor?.active ?? true);
  const [hours, setHours] = useState<string[]>(textsFromWorkingHours(doctor?.working_hours));
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await onSave('doctor', doctor?.id ?? null, {
      full_name: name, room, speciality, department_id: dept, slot_minutes: Number(slot), active, working_hours_text: hours,
    });
    setSaving(false);
    if (ok && !doctor) { setName(''); setRoom(''); setSpeciality(''); setHours(textsFromWorkingHours(null)); }
  }

  return (
    <form onSubmit={submit} className={card}>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-medium">{doctor ? doctor.full_name : 'Add a doctor'}</h3>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <label className="space-y-1 text-sm md:col-span-2">Name
          <input className={input} required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">Speciality
          <input className={input} maxLength={80} placeholder="e.g. Orthodontics" value={speciality} onChange={(e) => setSpeciality(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">Room
          <input className={input} value={room} onChange={(e) => setRoom(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">Department
          <select className={input} value={dept} onChange={(e) => setDept(e.target.value)}>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm">Slot length (minutes)
          <input className={input} type="number" min={5} max={60} value={slot} onChange={(e) => setSlot(e.target.value)} />
        </label>
      </div>
      <div className="mt-4 grid gap-2 md:grid-cols-2">
        {DAY_LABELS.map((label, d) => (
          <label key={label} className="flex items-center gap-3 text-sm">
            <span className="w-24 shrink-0 text-slate-600">{label}</span>
            <input
              className={input}
              placeholder="empty = closed"
              value={hours[d] ?? ''}
              onChange={(e) => setHours((h) => h.map((x, i) => (i === d ? e.target.value : x)))}
            />
          </label>
        ))}
      </div>
      <div className="mt-4 flex gap-2">
        <button disabled={saving} className={submitBtn}>
          {saving ? 'Saving…' : doctor ? 'Save doctor' : 'Add doctor'}
        </button>
        {doctor && (
          <button type="button" className={deleteBtn} onClick={() => onRemove('doctor', doctor.id, doctor.full_name)}>Delete</button>
        )}
      </div>
    </form>
  );
}

function ServiceCard({ service, departments, onSave, onRemove }: {
  service: Service | null; departments: Dept[]; onSave: Save; onRemove: Remove;
}) {
  const [name, setName] = useState(service?.name ?? '');
  const [dept, setDept] = useState(service?.department_id ?? departments[0]?.id ?? '');
  const [duration, setDuration] = useState(String(service?.duration_minutes ?? 30));
  const [price, setPrice] = useState(service ? String(service.price_cents / 100) : '0');
  const [currency, setCurrency] = useState(service?.currency ?? 'DZD');
  const [active, setActive] = useState(service?.active ?? true);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await onSave('service', service?.id ?? null, {
      name, department_id: dept, duration_minutes: Number(duration), price: Number(price), currency, active,
    });
    setSaving(false);
    if (ok && !service) { setName(''); setPrice('0'); }
  }

  return (
    <form onSubmit={submit} className={card}>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-medium">{service ? service.name : 'Add a service'}</h3>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-5">
        <label className="space-y-1 text-sm md:col-span-2">Name
          <input className={input} required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">Department
          <select className={input} value={dept} onChange={(e) => setDept(e.target.value)}>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm">Duration (min)
          <input className={input} type="number" min={5} max={480} value={duration} onChange={(e) => setDuration(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">Price
          <input className={input} type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">Currency
          <input className={input} maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value)} />
        </label>
      </div>
      <div className="mt-4 flex gap-2">
        <button disabled={saving} className={submitBtn}>
          {saving ? 'Saving…' : service ? 'Save service' : 'Add service'}
        </button>
        {service && (
          <button type="button" className={deleteBtn} onClick={() => onRemove('service', service.id, service.name)}>Delete</button>
        )}
      </div>
    </form>
  );
}

/** Removes one patient's personal data at this clinic. Owners and admins only. Refused while visits are upcoming. */
function PatientDeletion({ slug, onResult, onError }: {
  slug: string; onResult: (t: string) => void; onError: (t: string) => void;
}) {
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
      if (!r.ok) { onError(j.message ?? 'Could not delete the data.'); return; }
      onResult(`Patient data removed: ${j.appointments} visits, ${j.waitlist} waitlist entries, ${j.logs} log entries.`);
      setPhone(''); setConfirm('');
    } catch {
      onError('Could not delete the data. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={card}>
      <h2 className="text-lg font-semibold">Delete a patient's data</h2>
      <p className="mt-1 text-sm text-slate-500">
        Removes the name, phone and notes from this patient's visits and waitlist entries, and the phone from message logs.
        Visit records stay for the clinic's history. Refused while the patient has upcoming visits.
      </p>
      <form onSubmit={submit} className="mt-3 grid gap-3 md:grid-cols-3">
        <label className="space-y-1 text-sm">Patient phone
          <input className={input} required inputMode="tel" placeholder="0555 12 34 56 or +213 555 123 456" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">Type DELETE to confirm
          <input className={input} required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        <div className="flex items-end">
          <button disabled={busy || confirm !== 'DELETE'} className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            {busy ? 'Deleting…' : 'Delete patient data'}
          </button>
        </div>
      </form>
    </section>
  );
}
