import BookingWizard from '@/components/booking-wizard';

export default async function BookPage({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
  return <BookingWizard slug={clinicSlug} />;
}
