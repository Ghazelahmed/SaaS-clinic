import ReceptionBoard from '@/components/reception-board';

export const dynamic = 'force-dynamic';

export default async function ReceptionPage({ searchParams }: { searchParams: Promise<{ clinic?: string }> }) {
  const { clinic } = await searchParams;
  if (!clinic) {
    return <p className="p-8 text-slate-600">Add <code>?clinic=your-clinic-slug</code> to the address.</p>;
  }
  return <ReceptionBoard slug={clinic} />;
}
