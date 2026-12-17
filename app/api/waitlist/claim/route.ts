import { claimWaitlistSlot, BookingError } from '@/lib/bookings';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function page(title: string, body: string, status = 200): Response {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>` +
    `<body style="font-family:system-ui,sans-serif;max-width:480px;margin:48px auto;padding:0 20px;color:#0F172A"><h1>${title}</h1><p>${body}</p></body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/**
 * The link sent by SMS or email when a waitlisted slot opens. The first patient to open it claims the slot.
 * Anyone with the link can claim, so the link is only sent to the patient and expires after a few minutes.
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const clinic = u.searchParams.get('clinic') ?? '';
  const id = u.searchParams.get('id') ?? '';
  if (!UUID.test(clinic) || !UUID.test(id)) return page('Link not valid', 'This link is not valid.', 400);

  try {
    await claimWaitlistSlot(clinic, id);
    return page('Slot booked', 'Your appointment is booked. You can add it to your calendar from the booking page.');
  } catch (e) {
    const msg = e instanceof BookingError ? e.message : 'Something went wrong. Please call the clinic.';
    return page('Could not claim the slot', msg, 409);
  }
}
