'use client';

import { useEffect, useState } from 'react';
import { StaffSignIn } from './staff-sign-in';
import { readSession, staffFetch } from '@/lib/staff-session';
import { CURRENCIES, DEFAULT_CURRENCY } from '@/lib/currency';

type Msg = { kind: 'ok' | 'err'; text: string } | null;

const input = 'w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm';
const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
const button = 'rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50';
const ghost = 'rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 disabled:opacity-50';
const select = 'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm';

/** Parses the JSON error message from a failed request. */
async function errorText(r: Response, fallback: string) {
  if (r.status === 403) return 'This account is not an owner or admin of this clinic.';
  const j = await r.json().catch(() => ({}));
  return typeof j.message === 'string' ? j.message : fallback;
}

/** Clinic profile and staff accounts. The shell already checks the sign-in. */
export function AdminClinic({ slug }: { slug: string }) {
  const [checked, setChecked] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => { setSignedIn(!!readSession()); setChecked(true); }, []);

  if (!checked) return null;
  if (!signedIn) return <StaffSignIn title="Admin sign-in" onSignedIn={() => setSignedIn(true)} />;

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6 md:p-8">
      <ClinicProfile slug={slug} />
      <StaffAccounts slug={slug} />
    </div>
  );
}

/* ---------- Clinic name, logo, phone ---------- */

function ClinicProfile({ slug }: { slug: string }) {
  const [name, setName] = useState('');
  const [logo, setLogo] = useState('');
  const [phone, setPhone] = useState('');
  const [currency, setCurrency] = useState<string>(DEFAULT_CURRENCY);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    staffFetch(`/api/admin/clinic-profile?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) { setMsg({ kind: 'err', text: await errorText(r, 'Could not load the clinic profile.') }); return; }
        const j = await r.json();
        setName(j.name ?? ''); setLogo(j.logo_url ?? ''); setPhone(j.phone ?? ''); setCurrency(j.currency ?? DEFAULT_CURRENCY);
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
        body: JSON.stringify({ clinic: slug, values: { name, logo_url: logo, phone, currency } }),
      });
      if (!r.ok) { setMsg({ kind: 'err', text: await errorText(r, 'Save failed') }); return; }
      const j = await r.json();
      setPhone(j.phone ?? '');
      setCurrency(j.currency ?? currency);
      setMsg({ kind: 'ok', text: 'Clinic details saved. Every service now uses the new currency. The booking and TV pages show the new name and logo after a refresh.' });
    } catch {
      setMsg({ kind: 'err', text: 'Save failed. Check your connection and try again.' });
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const form = new FormData();
      form.append('clinic', slug);
      form.append('file', file);
      const r = await staffFetch('/api/admin/clinic-logo', { method: 'POST', body: form });
      if (!r.ok) { setMsg({ kind: 'err', text: await errorText(r, 'Upload failed') }); return; }
      const j = await r.json();
      setLogo(j.logo_url);
      setMsg({ kind: 'ok', text: 'Logo uploaded and saved.' });
    } catch {
      setMsg({ kind: 'err', text: 'Upload failed. Check your connection and try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={card}>
      <h2 className="text-lg font-semibold text-navy">Clinic name, logo and phone</h2>
      <form onSubmit={save} className="mt-4 grid gap-4 md:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="text-slate-600">Clinic name</span>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
        </label>
        <label className="space-y-1 text-sm">
          <span className="text-slate-600">Phone (any format, for example 0555 12 34 56)</span>
          <input className={input} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0555 12 34 56" />
        </label>
        <label className="space-y-1 text-sm md:col-span-2">
          <span className="text-slate-600">Currency for all prices</span>
          <select className={input} value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={busy}>
            {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
          </select>
          <span className="block text-xs text-slate-500">One unit for the whole clinic. Changing it updates every service price shown.</span>
        </label>
        <div className="space-y-2 text-sm md:col-span-2">
          <span className="text-slate-600">Logo</span>
          <div className="flex flex-wrap items-center gap-3">
            <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy}
              onChange={(e) => upload(e.target.files?.[0])} className="text-sm" />
            <span className="text-xs text-slate-500">PNG, JPG or WebP, 2 MB at most</span>
          </div>
          <label className="block space-y-1">
            <span className="text-slate-600">Or paste a web address (https://…), empty for none</span>
            <input className={input} value={logo} onChange={(e) => setLogo(e.target.value)} placeholder="https://example.com/logo.png" />
          </label>
        </div>
        {logo.startsWith('https://') && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} alt="Logo preview" className="h-16 w-auto justify-self-start rounded border border-slate-200 bg-white p-1" />
        )}
        <div className="flex items-center gap-3 md:col-span-2">
          <button className={button} disabled={busy}>Save clinic details</button>
          {msg && <span className={msg.kind === 'ok' ? 'text-sm text-emerald-700' : 'text-sm text-rose-700'}>{msg.text}</span>}
        </div>
      </form>
    </section>
  );
}

/* ---------- Staff: people, roles, logins ---------- */

interface Staff { id: string; has_login: boolean; email: string | null; full_name: string | null; role: string; doctor_id: string | null }
interface Doctor { id: string; full_name: string }
const ROLE_LABEL: Record<string, string> = { owner: 'Owner', admin: 'Admin', receptionist: 'Receptionist', doctor: 'Doctor' };
const ROLE_OPTIONS = ['receptionist', 'doctor', 'admin', 'owner'] as const;

function StaffAccounts({ slug }: { slug: string }) {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ full_name: '', email: '', password: '', role: 'receptionist', doctor_id: '' });
  const [loginFor, setLoginFor] = useState<Staff | null>(null);

  async function emailReset(s: Staff) {
    setBusy(true); setMsg(null);
    try {
      const r = await staffFetch('/api/admin/staff/reset', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, id: s.id }),
      });
      if (!r.ok) { setMsg({ kind: 'err', text: await errorText(r, 'Could not send the reset email.') }); return; }
      setMsg({ kind: 'ok', text: `A reset link was emailed to ${s.full_name ?? s.email ?? 'them'}. It opens a page where they choose a new password.` });
    } finally { setBusy(false); }
  }
  const [login, setLogin] = useState({ email: '', password: '' });
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const load = async () => {
    try {
      const [s, c] = await Promise.all([
        staffFetch(`/api/admin/staff?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' }),
        staffFetch(`/api/admin/catalogue?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' }),
      ]);
      if (!s.ok) { setMsg({ kind: 'err', text: await errorText(s, 'Could not load staff.') }); return; }
      setStaff((await s.json()).staff as Staff[]);
      if (c.ok) setDoctors((await c.json()).doctors as Doctor[]);
    } catch {
      setMsg({ kind: 'err', text: 'Could not load staff.' });
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [slug]);

  /** One request helper for every staff action. Returns true on success and shows errors inline. */
  const call = async (method: string, body: Record<string, unknown>) => {
    setBusy(true); setMsg(null);
    try {
      const r = await staffFetch('/api/admin/staff', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic: slug, ...body }),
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
    const values = {
      full_name: form.full_name,
      role: form.role,
      doctor_id: form.role === 'doctor' ? form.doctor_id : undefined,
      email: form.email || undefined,
      password: form.email ? form.password : undefined,
    };
    const ok = await call('POST', { values });
    if (ok) {
      setMsg({ kind: 'ok', text: form.email
        ? `Login created for ${form.email}. Give them the temporary password.`
        : `${form.full_name} added. Give them a login later with "Give login".` });
      setForm({ full_name: '', email: '', password: '', role: 'receptionist', doctor_id: '' });
    }
  };

  const giveLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginFor) return;
    const ok = await call('POST', {
      row_id: loginFor.id,
      values: { full_name: loginFor.full_name, role: loginFor.role, doctor_id: loginFor.doctor_id, email: login.email, password: login.password },
    });
    if (ok) { setMsg({ kind: 'ok', text: `Login created for ${login.email}.` }); setLoginFor(null); setLogin({ email: '', password: '' }); }
  };

  const changeRole = (s: Staff, role: string, doctorId: string | null) =>
    call('PATCH', { id: s.id, values: { role, doctor_id: role === 'doctor' ? doctorId : null } });

  const resetPassword = async (s: Staff) => {
    const ok = await call('PATCH', { id: s.id, values: { password: newPassword } });
    if (ok) { setMsg({ kind: 'ok', text: `Password changed for ${s.email}.` }); setResetFor(null); setNewPassword(''); }
  };

  const remove = async (s: Staff) => {
    const label = s.full_name ?? s.email ?? 'this person';
    if (!window.confirm(`Remove ${label} from this clinic? A login, if any, is kept but loses access here.`)) return;
    const ok = await call('DELETE', { id: s.id });
    if (ok) setMsg({ kind: 'ok', text: `${label} removed from this clinic.` });
  };

  return (
    <section className={card}>
      <h2 className="text-lg font-semibold text-navy">Staff</h2>
      <p className="mt-1 text-sm text-slate-500">
        Add people by name first, then give them a login (email and password) whenever you are ready.
        A doctor must be linked to a doctor record. Owners and admins can change roles and passwords.
      </p>

      <form onSubmit={add} className="mt-4 grid gap-3 md:grid-cols-6">
        <input className={input + ' md:col-span-2'} placeholder="Full name" required minLength={2} value={form.full_name}
          onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
        <input className={input} type="email" placeholder="Email (optional)" value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input className={input} type="text" placeholder="Temporary password" value={form.password} disabled={!form.email}
          minLength={10} required={!!form.email} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <select className={input} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
          {ROLE_OPTIONS.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </select>
        <select className={input} value={form.doctor_id} disabled={form.role !== 'doctor'} required={form.role === 'doctor'}
          onChange={(e) => setForm({ ...form, doctor_id: e.target.value })}>
          <option value="">{form.role === 'doctor' ? 'Choose doctor' : 'No doctor'}</option>
          {doctors.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
        </select>
        <button className={button + ' md:col-span-6 md:justify-self-start'} disabled={busy}>Add person</button>
      </form>

      {msg && <p className={`mt-3 text-sm ${msg.kind === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</p>}

      <ul className="mt-5 divide-y divide-slate-100">
        {staff.map((s) => (
          <li key={s.id} className="py-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-[14rem] flex-1">
                <p className="text-sm font-medium text-navy">{s.full_name ?? s.email}</p>
                <p className="text-xs text-slate-500">
                  {ROLE_LABEL[s.role] ?? s.role}
                  {' · '}{s.has_login ? `login: ${s.email}` : 'no login yet'}
                  {s.doctor_id ? ' · linked to a doctor' : ''}
                </p>
              </div>
              <select className={select} value={s.role} disabled={busy}
                onChange={(e) => changeRole(s, e.target.value, s.doctor_id)}>
                {ROLE_OPTIONS.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </select>
              {s.role === 'doctor' && (
                <select className={select} value={s.doctor_id ?? ''} disabled={busy}
                  onChange={(e) => changeRole(s, 'doctor', e.target.value)}>
                  <option value="">Choose doctor</option>
                  {doctors.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
                </select>
              )}
              {!s.has_login && (
                <button className={ghost} disabled={busy} onClick={() => { setLoginFor(s); setLogin({ email: '', password: '' }); }}>Give login</button>
              )}
              {s.has_login && (
                <button className={ghost} disabled={busy} onClick={() => emailReset(s)}>Email reset link</button>
              )}
              {s.has_login && (resetFor === s.id ? (
                <span className="flex items-center gap-2">
                  <input className={input + ' w-44'} type="text" placeholder="New password (10+)" value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)} />
                  <button className={button} disabled={busy || newPassword.length < 10} onClick={() => resetPassword(s)}>Save</button>
                  <button className={ghost} onClick={() => { setResetFor(null); setNewPassword(''); }}>Cancel</button>
                </span>
              ) : (
                <button className={ghost} disabled={busy} onClick={() => setResetFor(s.id)}>Change password</button>
              ))}
              <button className={ghost} disabled={busy} onClick={() => remove(s)}>Remove</button>
            </div>

            {loginFor?.id === s.id && (
              <form onSubmit={giveLogin} className="mt-3 grid gap-3 rounded-xl bg-slate-50 p-3 md:grid-cols-4">
                <input className={input} type="email" required placeholder="Email for the login" value={login.email}
                  onChange={(e) => setLogin({ ...login, email: e.target.value })} />
                <input className={input} type="text" required minLength={10} placeholder="Temporary password (10+)" value={login.password}
                  onChange={(e) => setLogin({ ...login, password: e.target.value })} />
                <button className={button} disabled={busy}>Create login</button>
                <button type="button" className={ghost} onClick={() => setLoginFor(null)}>Cancel</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
