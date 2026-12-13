import TvDisplay from '@/components/tv-display';

export const dynamic = 'force-dynamic';

export default async function TvPage({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
  return <TvDisplay slug={clinicSlug} />;
}
