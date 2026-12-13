'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { readSession, staffFetch } from '@/lib/staff-session';

const DEFAULT_CLINIC = 'atlas-polyclinic';
const MANAGER_ROLES = ['owner', 'admin'];

/**
 * A small floating bar for owners and admins on every screen outside /admin.
 * Lets them jump between the live TV, reception, booking and the admin console, and back.
 * Nothing is shown to patients or to receptionists and doctors.
 */
export function AdminBar() {
  const pathname = usePathname() ?? '';
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (pathname.startsWith('/admin') || !readSession()) { setShow(false); return; }
    staffFetch(`/api/me?clinic=${DEFAULT_CLINIC}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setShow(!!j && MANAGER_ROLES.includes(j.role)))
      .catch(() => setShow(false));
  }, [pathname]);

  if (!show) return null;
  const link = 'rounded-full px-3 py-1.5 text-white/90 hover:bg-white/10';
  return (
    <div className="fixed bottom-3 right-3 z-50 flex items-center gap-1 rounded-full bg-navy/95 p-1 text-xs shadow-lg ring-1 ring-white/10">
      <Link href={`/admin/dashboard?clinic=${DEFAULT_CLINIC}`} className={`${link} bg-brand font-medium text-white`}>← Admin</Link>
      <Link href={`/tv/${DEFAULT_CLINIC}`} className={link}>Live TV</Link>
      <Link href={`/dashboard/reception?clinic=${DEFAULT_CLINIC}`} className={link}>Reception</Link>
      <Link href={`/book/${DEFAULT_CLINIC}`} className={link}>Booking</Link>
    </div>
  );
}
