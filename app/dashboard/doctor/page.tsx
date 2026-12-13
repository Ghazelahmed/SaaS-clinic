import DoctorWorkspace from '@/components/doctor-workspace';

export const dynamic = 'force-dynamic';

export default async function DoctorPage({ searchParams }: { searchParams: Promise<{ clinic?: string; doctor?: string }> }) {
  const { clinic, doctor } = await searchParams;
  if (!clinic || !doctor) {
    return <p className="p-8 text-slate-600">Add <code>?clinic=slug&amp;doctor=id</code> to the address.</p>;
  }
  return <DoctorWorkspace slug={clinic} doctorId={doctor} />;
}
