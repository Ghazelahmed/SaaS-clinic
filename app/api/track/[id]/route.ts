import { NextResponse } from 'next/server';
import { handleError, noStore } from '@/lib/http';
import { trackTicket } from '@/lib/track';

export const dynamic = 'force-dynamic';

/** Public ticket status for the patient's tracking page. Contains no personal data. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const data = await trackTicket(id);
    if (!data) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    return NextResponse.json(data, { headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
