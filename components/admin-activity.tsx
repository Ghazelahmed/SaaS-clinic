'use client';

import { useEffect, useState } from 'react';
import { staffFetch } from '@/lib/staff-session';

interface Entry { id: string; actor_name: string | null; action: string; summary: string; created_at: string }

/** Who changed what in the admin, most recent first. */
export function AdminActivity({ slug }: { slug: string }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    staffFetch(`/api/admin/activity?clinic=${encodeURIComponent(slug)}`, { cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { setError(j.message ?? 'Could not load the activity log.'); return; }
        setEntries(j.entries);
      })
      .catch(() => setError('Could not load the activity log.'));
  }, [slug]);

  return (
    <section className="mx-auto max-w-4xl space-y-4 p-6 md:p-8">
      <header>
        <h1 className="text-2xl font-semibold text-navy">Activity</h1>
        <p className="mt-1 text-sm text-slate-500">The last 200 changes: prices, doctors, staff, payments, absences, expenses and cash closes.</p>
      </header>
      {error && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {entries && entries.length === 0 && <p className="text-slate-500">Nothing has been changed yet.</p>}
      {entries && entries.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-sm">
          {entries.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-sm">
              <span className="tabular w-36 text-xs text-slate-500">
                {new Date(e.created_at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}
              </span>
              <span className="font-medium text-navy">{e.actor_name ?? 'Someone'}</span>
              <span className="min-w-0 flex-1 text-slate-700">{e.summary}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
