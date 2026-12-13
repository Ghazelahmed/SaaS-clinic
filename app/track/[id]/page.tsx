import TrackView from '@/components/track-view';

export const dynamic = 'force-dynamic';

/** Patient page opened from the QR code on a printed queue ticket. */
export default async function TrackPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TrackView ticketId={id} />;
}
