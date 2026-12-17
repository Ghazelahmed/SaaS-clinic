import { feedForToken } from '@/lib/calendar-feed';

export const dynamic = 'force-dynamic';

/**
 * The patient's calendar feed. Their calendar app subscribes to this address and refreshes it,
 * so changes and cancellations reach the calendar. The random token in the address is the only key.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{48}$/.test(token)) return new Response('Not found', { status: 404 });
  const ics = await feedForToken(token);
  if (!ics) return new Response('Not found', { status: 404 });
  return new Response(ics, {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
