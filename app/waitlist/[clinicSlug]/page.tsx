import WaitlistForm from '@/components/waitlist-form';

export const dynamic = 'force-dynamic';

/** Patients who find no slot on their day join the waitlist here. */
export default async function WaitlistPage({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
  return <WaitlistForm clinicSlug={clinicSlug} />;
}
