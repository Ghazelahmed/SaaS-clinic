'use client';

import { useEffect, useState } from 'react';
import { StaffSignIn } from './staff-sign-in';
import AdminCatalogue from './admin-catalogue';
import { readSession, staffFetch } from '@/lib/staff-session';

type Msg = { kind: 'ok' | 'err'; text: string } | null;

const input = 'w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm';
const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
const button = 'rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50';
const ghost = 'rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 disabled:opacity-50';

/** Parses the JSON error message from a failed request. */
async function errorText(r: Response, fallback: string) {
  const j = await r.json().catch(() => ({}));
  return typeof j.message === 'string' ? j.message : fallback;
}

/** One gate for the whole admin page: sign in once, then show clinic profile, staff and catalogue. */
export function AdminClinic({ slug }: { slug: string }) {
  const [checked, setChecked] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => { setSignedIn(!!readSession()); setChecked(true); }, []);

  if (!checked) return null;
  if (!signedIn) return <StaffSignIn title="Admin sign-in" onSignedIn={() => setSignedIn(true)} />;

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      <ClinicProfile slug={slug} />
      <StaffAccounts slug={slug} />
      <AdminCatalogue slug={slug} />
    </div>
  );
}

/* ---------- Clinic name, logo, phone ---------- */

function ClinicProfile({ slug }: { slug: string }) {
  const [name, setName] = useState('');
  const [logo, setLogo] = useState('');
  const [phone, setPhone] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    staffFetch(`/api/admin/clinic-profile?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) { setMsg({ kind: 'err', text: await errorText(r, 'Could not load the clinic profile.') }); return; }
        const j = await r.json();
        setName(j.name ?? ''); setLogo(j.logo_url ?? ''); setPhone(j.phone ?? '');
      })
      .catch(() => setMsg({ kind: 'err', text: 'Could not load the clinic profile.' }));
  }, [slug]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const r = await staffFetch('/api/admin/clinic-profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, values: { name, logo_url: logo, phone } }),
      });
      if (!r.ok) { setMsg({ kind: 'err', text: await errorText(r, 'Save failed') }); return; }
      setMsg({ kind: 'ok', text: 'Clinic profile saved. The booking and TV pages show the new name and logo after a refresh.' });
    } catch {
      setMsg({ kind: 'err', text: 'Save failed. Check your connection and try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={card}>
      <h2 className="text-lg font-semibold text-navy">Clinic name and logo</h2>
      <form onSubmit={save} className="mt-4 grid gap-4 md:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="text-slate-600">Clinic name</span>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
        </label>
        <label className="space-y-1 text-sm">
          <span className="text-slate-600">Phone (international format)</span>
          <input className={input} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+213555123456" />
        </label>
        <label className="space-y-1 text-sm md:col-span-2">
          <span className="text-slate-600">Logo web address (https://…), empty for none</span>
          <input className={input} value={logo} onChange={(e) => setLogo(e.target.value)} placeholder="https://example.com/logo.png" />
        </label>
        {logo.startsWith('https://') && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} alt="Logo preview" className="h-16 w-auto justify-self-start rounded border border-slate-200 bg-white p-1" />
        )}
        <div className="md:col-span-2 flex items-center gap-3">
          <button className={button} disabled={busy}>Save clinic details</button>
          {msg && <span className={msg.kind === 'ok' ? 'text-sm text-emerald-700' : 'text-sm text-rose-700'}>{msg.text}</span>}
        </div>
      </form>
    </section>
  );
}

/* ---------- Staff accounts ---------- */

interface Staff { user_id: string; email: string; role: string; doctor_id: string | null }
interface Doctor { id: string; full_name: string }
const ROLE_LABEL: Record<string, string> = {
  owner: 'Owner', admin: 'Admin', receptionist: 'Receptionist', doctor: 'Doctor',
};

function StaffAccounts({ slug }: { slug: string }) {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ email: '', password: '', role: 'receptionist', doctor_id: '' });
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const load = async () => {
    try {
      const [s, c] = await Promise.all([
        staffFetch(`/api/admin/staff?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' }),
        staffFetch(`/api/admin/catalogue?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' }),
      ]);
      if (!s.ok) { setMsg({ kind: 'err', text: await errorText(s, 'Could not load staff accounts.') }); return; }
      setStaff((await s.json()).staff as Staff[]);
      if (c.ok) setDoctors((await c.json()).doctors as Doctor[]);
    } catch {
      setMsg({ kind: 'err', text: 'Could not load staff accounts.' });
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [slug]);

  const call = async (method: string, values: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
    setBusy(true); setMsg(null);
    try {
      const r = await staffFetch('/api/admin/staff', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, values, ...extra }),
      });
      if (!r.ok) { setMsg({ kind: 'err', text: await errorText(r, 'Something went wrong') }); return false; }
      await load();
      return true;
    } catch {
      setMsg({ kind: 'err', text: 'Could not reach the server. Try again.' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await call('POST', { ...form, doctor_id: form.role === 'doctor' ? form.doctor_id : undefined });
    if (ok) {
      setMsg({ kind: 'ok', text: `Account created for ${form.email}. Give them the temporary password and ask them to keep it safe.` });
      setForm({ email: '', password: '', role: 'receptionist', doctor_id: '' });
    }
  };

  const changeRole = (s: Staff, role: string, doctorId: string | null) =>
    call('PATCH', { role, doctor_id: role === 'doctor' ? doctorId : null }, { user_id: s.user_id });

  const resetPassword = async (s: Staff) => {
    const ok = await call('PATCH', { password: newPassword }, { user_id: s.user_id });
    if (ok) { setMsg({ kind: 'ok', text: `Password changed for ${s.email}.` }); setResetFor(null); setNewPassword(''); }
  };

  const remove = async (s: Staff) => {
    if (!window.confirm(`Remove ${s.email} from this clinic? Their login stays, but they lose access here.`)) return;
    const ok = await call('DELETE', {}, { user_id: s.user_id });
    if (ok) setMsg({ kind: 'ok', text: `${s.email} removed from this clinic.` });
  };

  return (
    <section className={card}>
      <h2 className="text-lg font-semibold text-navy">Staff accounts</h2>
      <p className="mt-1 text-sm text-slate-500">
        Create logins for receptionists, doctors and admins. A doctor login must be linked to a doctor.
        Owners and admins can change roles and passwords. You cannot remove your own access.
      </p>

      <form onSubmit={add} className="mt-4 grid gap-3 md:grid-cols-5">
        <input className={input} type="email" placeholder="Email" value={form.email} required
          onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input className={input} type="text" placeholder="Temporary password (10+)" value={form.password} required minLength={10}
          onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <select className={input} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
          <option value="receptionist">Receptionist</option>
          <option value="doctor">Doctor</option>
          <option value="admin">Admin</option>
          <option value="owner">Owner</option>
        </select>
        <select className={input} value={form.doctor_id} disabled={form.role !== 'doctor'} required={form.role === 'doctor'}
          onChange={(e) => setForm({ ...form, doctor_id: e.target.value })}>
          <option value="">{form.role === 'doctor' ? 'Choose doctor' : 'No doctor'}</option>
          {doctors.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
        </select>
        <button className={button} disabled={busy}>Create account</button>
      </form>

      {msg && <p className={`mt-3 text-sm ${msg.kind === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</p>}

      <ul className="mt-5 divide-y divide-slate-100">
        {staff.map((s) => (
          <li key={s.user_id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-[14rem] flex-1">
              <p className="text-sm font-medium text-navy">{s.email}</p>
              <p className="text-xs text-slate-500">{ROLE_LABEL[s.role] ?? s.role}{s.doctor_id ? ' · linked to a doctor' : ''}</p>
            </div>
            <select className={input + ' w-auto'} value={s.role} disabled={busy}
              onChange={(e) => changeRole(s, e.target.value, s.doctor_id)}>
              <option value="receptionist">Receptionist</option>
              <option value="doctor">Doctor</option>
              <option value="admin">Admin</option>
              <option value="owner">Owner</option>
            </select>
            {s.role === 'doctor' && (
              <select className={input + ' w-auto'} value={s.doctor_id ?? ''} disabled={busy}
                onChange={(e) => changeRole(s, 'doctor', e.target.value)}>
                <option value="">Choose doctor</option>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
              </select>
            )}
            {resetFor === s.user_id ? (
              <span className="flex items-center gap-2">
                <input className={input + ' w-44'} type="text" placeholder="New password (10+)" value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)} />
                <button className={button} disabled={busy || newPassword.length < 10} onClick={() => resetPassword(s)}>Save</button>
                <button className={ghost} onClick={() => { setResetFor(null); setNewPassword(''); }}>Cancel</button>
              </span>
            ) : (
              <button className={ghost} disabled={busy} onClick={() => setResetFor(s.user_id)}>Change password</button>
            )}
            <button className={ghost} disabled={busy} onClick={() => remove(s)}>Remove</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
