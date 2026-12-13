import ManageBookings from '@/components/manage-bookings';

export const dynamic = 'force-dynamic';

/** Patients see and cancel their own upcoming visits, verified by a code. */
export default async function ManagePage({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
  return <ManageBookings clinicSlug={clinicSlug} />;
}
