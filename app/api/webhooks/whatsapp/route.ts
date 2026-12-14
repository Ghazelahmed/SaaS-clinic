import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cancelAppointment, claimWaitlistSlot, BookingError } from '@/lib/bookings';
import { db } from '@/lib/supabase';
import { MESSAGES, format, type Locale } from '@/lib/i18n/messages';
import { isLocale } from '@/lib/i18n/resolve';
import { isWithinReplyWindow } from '@/lib/wa-window';

/** Same-day and cutoff rule for patient confirm and cancel. Unknown appointments fall through to the normal not-found error. */
async function replyAllowed(clinicId: string, appointmentId: string): Promise<boolean> {
  const { data: appt } = await db()
    .from('appointments').select('starts_at, status').eq('id', appointmentId).eq('clinic_id', clinicId).maybeSingle();
  if (!appt) return true;
  const { data: clinic } = await db().from('clinics').select('timezone').eq('id', clinicId).single();
  return isWithinReplyWindow(new Date(appt.starts_at), new Date(), clinic?.timezone ?? 'UTC');
}

/** Language of the appointment, so replies match what the patient chose when booking. */
async function localeOf(appointmentId: string): Promise<Locale> {
  const { data } = await db().from('appointments').select('locale').eq('id', appointmentId).maybeSingle();
  return data && isLocale(data.locale) ? data.locale : 'en';
}

export const dynamic = 'force-dynamic';

/** Meta webhook verification handshake. */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  if (sp.get('hub.mode') === 'subscribe' && sp.get('hub.verify_token') === process.env.WHATSAPP_VERIFY_TOKEN) {
    return new NextResponse(sp.get('hub.challenge') ?? '', { status: 200 });
  }
  return new NextResponse('forbidden', { status: 403 });
}

function signatureOk(raw: string, header: string | null): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return process.env.NODE_ENV !== 'production'; // allow unsigned payloads only in dev
  if (!header?.startsWith('sha256=')) return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`);
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

async function reply(to: string, text: string) {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId) return; // mock mode: nothing is sent, the logic still runs
  await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: to.replace('+', ''), type: 'text', text: { body: text } }),
  });
}

/**
 * Handles button replies from patients:
 *   CONFIRM:<appointmentId>  acknowledge the visit
 *   MODIFY:<appointmentId>   ask reception to change the visit (the visit is not changed here)
 *   CANCEL:<appointmentId>   cancel, then offer the slot to the waitlist
 *   CLAIM:<waitlistId>       claim a freed slot (first come, first served)
 *
 * WHATSAPP_CLINIC_ID scopes each event to a clinic, since Meta sends no slug.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!signatureOk(raw, req.headers.get('x-hub-signature-256'))) {
    return new NextResponse('bad signature', { status: 401 });
  }

  const clinicId = process.env.WHATSAPP_CLINIC_ID;
  if (!clinicId) return new NextResponse('not configured', { status: 500 });

  let payload: any;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new NextResponse('bad json', { status: 400 });
  }

  const messages: any[] = (payload.entry ?? []).flatMap((e: any) =>
    (e.changes ?? []).flatMap((c: any) => c.value?.messages ?? []),
  );

  for (const msg of messages) {
    const buttonId: string | undefined = msg.interactive?.button_reply?.id;
    const from: string | undefined = msg.from ? `+${msg.from}` : undefined;
    if (!buttonId || !from) continue;

    // Meta can redeliver a payload. Cancel and claim are safe to repeat: the second call returns
    // "not found" or "expired" instead of changing anything. Confirm just logs an acknowledgement.
    const [action, id] = buttonId.split(':');
    if (!id) continue;

    // Meta redelivers payloads now and then. webhook_events holds each message id once, so a repeat is skipped.
    if (msg.id) {
      const { error: dupErr } = await db().from('webhook_events').insert({ id: String(msg.id) });
      if (dupErr?.code === '23505') continue;
      if (dupErr) console.error('[whatsapp webhook] dedupe insert failed', dupErr);
    }

    try {
      if (action === 'CONFIRM' || action === 'CANCEL' || action === 'MODIFY') {
        const loc = await localeOf(id);
        if (!(await replyAllowed(clinicId, id))) {
          await reply(from, MESSAGES[loc]['wa.windowClosed']);
          continue;
        }
      }

      if (action === 'CONFIRM') {
        const loc = await localeOf(id);
        await db().from('appointments').update({ patient_confirmed_at: new Date().toISOString() })
          .eq('id', id).eq('clinic_id', clinicId).eq('status', 'scheduled');
        await db().from('notification_logs').insert({
          clinic_id: clinicId, appointment_id: id, channel: 'whatsapp',
          template: 'visit_confirmed', recipient: from, status: 'delivered',
        });
        await reply(from, MESSAGES[loc]['wa.confirmed']);
      } else if (action === 'MODIFY') {
        const loc = await localeOf(id);
        // The appointment stays as it is. Reception sees the request and calls the patient.
        await db().from('appointments').update({ modify_requested_at: new Date().toISOString() })
          .eq('id', id).eq('clinic_id', clinicId).eq('status', 'scheduled');
        const { data: clinicRow } = await db().from('clinics').select('slug').eq('id', clinicId).maybeSingle();
        const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '');
        const link = base && clinicRow?.slug ? ` ${base}/manage/${clinicRow.slug}` : '';
        await reply(from, MESSAGES[loc]['wa.modifyRequested'] + link);
      } else if (action === 'CANCEL') {
        const loc = await localeOf(id);
        const { offered } = await cancelAppointment(clinicId, id);
        await reply(from, MESSAGES[loc]['wa.canceled'] + (offered ? MESSAGES[loc]['wa.canceledOffered'] : ''));
      } else if (action === 'CLAIM') {
        const { appointmentId } = await claimWaitlistSlot(clinicId, id);
        const loc = await localeOf(appointmentId);
        await reply(from, format(MESSAGES[loc]['wa.claimed'], { ref: appointmentId.slice(0, 8) }));
      }
    } catch (e) {
      if (e instanceof BookingError) {
        await reply(from, e.message);
      } else {
        console.error('[whatsapp webhook]', e);
      }
    }
  }

  // Always 200 so Meta does not retry endlessly on our own handling errors.
  return NextResponse.json({ received: true });
}
