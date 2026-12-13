import Link from 'next/link';

const SLUG = 'atlas-polyclinic';

const screens = [
  { href: `/book/${SLUG}`, title: 'Patient booking', note: 'Service, doctor and time, then WhatsApp code' },
  { href: `/dashboard/reception?clinic=${SLUG}`, title: 'Reception command center', note: 'Timeline, walk-ins, live queue (needs staff token)' },
  { href: `/dashboard/doctor?clinic=${SLUG}&doctor=00000000-0000-4000-8000-0000000000a1`, title: 'Doctor workspace', note: 'Call next patient (needs staff token)' },
  { href: `/tv/${SLUG}`, title: 'Lobby TV', note: 'Full-screen, anonymised, polled every 4 seconds' },
];

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-2xl font-semibold tracking-tight">Clinic &amp; Dental Appointments</h1>
      <p className="mt-1 text-slate-600">Seed clinic: Atlas Polyclinic. Run the migration first.</p>
      <ul className="mt-6 grid gap-3">
        {screens.map((s) => (
          <li key={s.href}>
            <Link href={s.href} className="block rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-brand/50">
              <span className="block font-medium">{s.title}</span>
              <span className="text-sm text-slate-500">{s.note}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
