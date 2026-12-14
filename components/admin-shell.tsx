'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { LayoutDashboard, Receipt, Building2, Settings, Tv, Stethoscope, LogOut, MonitorSmartphone, History } from 'lucide-react';
import { StaffSignIn } from './staff-sign-in';
import { readSession, signOut, staffFetch } from '@/lib/staff-session';

export type AdminSection = 'overview' | 'visits' | 'clinic' | 'catalogue' | 'activity' | 'settings';

const NAV: { key: AdminSection; label: string; href: (s: string) => string; icon: typeof LayoutDashboard }[] = [
  { key: 'overview', label: 'Overview', href: (s) => `/admin/dashboard?clinic=${s}`, icon: LayoutDashboard },
  { key: 'visits', label: 'Visits & payments', href: (s) => `/admin/visits?clinic=${s}`, icon: Receipt },
  { key: 'clinic', label: 'Clinic & staff', href: (s) => `/admin/clinic?clinic=${s}`, icon: Building2 },
  { key: 'catalogue', label: 'Doctors & services', href: (s) => `/admin/catalogue?clinic=${s}`, icon: Stethoscope },
  { key: 'activity', label: 'Activity', href: (s) => `/admin/activity?clinic=${s}`, icon: History },
  { key: 'settings', label: 'Booking & display', href: (s) => `/admin/settings?clinic=${s}`, icon: Settings },
];

const MANAGER_ROLES = ['owner', 'admin'];

/**
 * Shell for every admin screen. Only owners and admins get in. Shows the sidebar
 * and links to the live screens of the app (TV, reception, doctor, booking).
 */
export function AdminShell({ active, slug, children }: { active: AdminSection; slug: string; children: React.ReactNode }) {
  const [state, setState] = useState<'checking' | 'signed_out' | 'denied' | 'ok'>('checking');
  const [role, setRole] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!readSession()) { setState('signed_out'); return; }
    setState('checking');
    staffFetch(`/api/me?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' })
      .then(async (r) => {
        if (r.status === 401) { setState('signed_out'); return; }
        const j = await r.json().catch(() => ({}));
        setRole(j.role ?? '');
        setState(MANAGER_ROLES.includes(j.role) ? 'ok' : 'denied');
      })
      .catch(() => setState('signed_out'));
  }, [slug, tick]);

  if (state === 'checking') return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  if (state === 'signed_out') {
    return <div className="p-6"><StaffSignIn title="Admin sign-in" onSignedIn={() => setTick((t) => t + 1)} /></div>;
  }
  if (state === 'denied') {
    return (
      <div className="mx-auto mt-16 max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-lg font-semibold text-navy">Admins only</h1>
        <p className="mt-2 text-sm text-slate-600">This area is for owners and admins. Your role here is {role || 'staff'}.</p>
        <div className="mt-5 flex justify-center gap-3 text-sm">
          <Link className="rounded-lg bg-brand px-4 py-2 font-medium text-white" href={`/dashboard/reception?clinic=${slug}`}>Reception</Link>
          <button className="rounded-lg border border-slate-300 px-4 py-2 text-slate-700"
            onClick={() => { signOut(); setTick((t) => t + 1); }}>Sign out</button>
        </div>
      </div>
    );
  }

  const links = [
    { label: 'Live TV', href: `/tv/${slug}`, icon: Tv },
    { label: 'Reception', href: `/dashboard/reception?clinic=${slug}`, icon: MonitorSmartphone },
    { label: 'Doctor view', href: `/dashboard/doctor?clinic=${slug}`, icon: Stethoscope },
  ];

  return (
    <div className="min-h-screen bg-slate-50 md:flex">
      <aside className="border-b border-navy/10 bg-navy text-slate-200 md:sticky md:top-0 md:h-screen md:w-64 md:shrink-0 md:border-b-0">
        <div className="flex items-center justify-between px-5 py-4 md:block md:py-6">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-teal-300">Admin</p>
            <p className="text-base font-semibold text-white">Clinic console</p>
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:block md:space-y-1 md:overflow-visible md:pb-0">
          {NAV.map((item) => {
            const Icon = item.icon;
            const on = item.key === active;
            return (
              <Link key={item.key} href={item.href(slug)}
                className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${on ? 'bg-white/10 text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white'}`}>
                <Icon size={16} /> {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="hidden px-5 pb-2 pt-6 text-[11px] uppercase tracking-[0.2em] text-slate-500 md:block">Open the app</div>
        <nav className="hidden px-3 md:block md:space-y-1">
          {links.map((l) => {
            const Icon = l.icon;
            return (
              <Link key={l.label} href={l.href} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-white/5 hover:text-white">
                <Icon size={16} /> {l.label}
              </Link>
            );
          })}
        </nav>
        <div className="hidden px-3 pb-6 pt-8 md:block">
          <button onClick={() => { signOut(); setTick((t) => t + 1); }}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-400 hover:bg-white/5 hover:text-white">
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-2 text-sm md:hidden">
          {links.map((l) => <Link key={l.label} href={l.href} className="rounded-full border border-slate-300 px-3 py-1 text-slate-700">{l.label}</Link>)}
          <button onClick={() => { signOut(); setTick((t) => t + 1); }} className="ml-auto text-slate-500">Sign out</button>
        </div>
        {children}
      </div>
    </div>
  );
}
