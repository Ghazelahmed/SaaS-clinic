import 'server-only';
import { db } from './supabase';
import { templatePayload, type WaTemplate } from './wa-payload';

export type Channel = 'whatsapp' | 'email' | 'sms';

export interface Message {
  clinicId: string;
  appointmentId?: string;
  waitlistId?: string;
  template: string; // internal name for logs, e.g. booking_confirmation, delay_notice
  phone?: string; // E.164
  email?: string;
  text: string; // plain text used for email and SMS
  buttons?: { id: string; title: string }[]; // WhatsApp reply buttons (max 3)
  waTemplate?: WaTemplate; // approved WhatsApp template. Required for messages the clinic starts.
}

interface SendResult {
  ok: boolean;
  providerId?: string;
  error?: string;
}

const IS_PROD = process.env.NODE_ENV === 'production';

/**
 * Template names, as approved in Meta Business Manager. Override with env vars if you named them differently.
 * Body parameter order for each is documented in README "WhatsApp templates".
 */
export const WA_TEMPLATES = {
  otp: process.env.WA_TEMPLATE_OTP ?? 'otp_code',
  confirmation: process.env.WA_TEMPLATE_CONFIRMATION ?? 'booking_confirmation',
  delay: process.env.WA_TEMPLATE_DELAY ?? 'delay_notice',
  waitlist: process.env.WA_TEMPLATE_WAITLIST ?? 'waitlist_offer',
  reminder: process.env.WA_TEMPLATE_REMINDER ?? 'appointment_reminder',
} as const;

/**
 * Production must never pretend a message was sent. Without credentials the send fails and the
 * failure is written to notification_logs. Outside production the mock returns success so the flow can be run.
 */
function notConfigured(what: string): SendResult {
  return IS_PROD ? { ok: false, error: `${what} is not configured` } : { ok: true, providerId: `mock-${what}` };
}

async function sendWhatsApp(m: Message): Promise<SendResult> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!m.phone) return { ok: false, error: 'no phone' };
  if (!token || !phoneId) return notConfigured('whatsapp');

  const body = m.waTemplate
    ? { messaging_product: 'whatsapp', to: m.phone.replace('+', ''), type: 'template', template: templatePayload(m.waTemplate, m.buttons) }
    : {
        messaging_product: 'whatsapp',
        to: m.phone.replace('+', ''),
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: m.text },
          action: { buttons: (m.buttons ?? []).map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title } })) },
        },
      };

  const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: JSON.stringify(json).slice(0, 500) };
  return { ok: true, providerId: json.messages?.[0]?.id };
}

async function sendEmail(m: Message): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFY_FROM_EMAIL;
  if (!m.email) return { ok: false, error: 'no email address' };
  if (!key || !from) return notConfigured('email');

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [m.email], subject: m.template.replaceAll('_', ' '), text: m.text }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: JSON.stringify(json).slice(0, 500) };
  return { ok: true, providerId: json.id };
}

async function sendSms(m: Message): Promise<SendResult> {
  // No SMS provider is wired yet. In production this fails until one is added here.
  if (!m.phone) return { ok: false, error: 'no phone' };
  return notConfigured('sms');
}

/**
 * Multi-channel fallback: WhatsApp first, then email, then SMS.
 * Every attempt is written to notification_logs.
 */
export async function dispatch(m: Message): Promise<{ channel: Channel | null }> {
  const attempts: [Channel, () => Promise<SendResult>][] = [
    ['whatsapp', () => sendWhatsApp(m)],
    ['email', () => sendEmail(m)],
    ['sms', () => sendSms(m)],
  ];

  const reachable: Record<Channel, boolean> = {
    whatsapp: !!m.phone,
    sms: !!m.phone,
    email: !!m.email,
  };

  for (const [channel, send] of attempts) {
    if (!reachable[channel]) continue;

    let result: SendResult;
    try {
      result = await send();
    } catch (e) {
      result = { ok: false, error: e instanceof Error ? e.message : 'unknown error' };
    }

    await db().from('notification_logs').insert({
      clinic_id: m.clinicId,
      appointment_id: m.appointmentId ?? null,
      waitlist_id: m.waitlistId ?? null,
      channel,
      template: m.template,
      recipient: channel === 'email' ? m.email ?? '' : m.phone ?? '',
      status: result.ok ? 'sent' : 'failed',
      provider_message_id: result.providerId ?? null,
      error: result.error ?? null,
    });

    if (result.ok) return { channel };
  }
  return { channel: null };
}

/**
 * Delivers a one-time code to the patient. Not tied to a clinic, so it is not written to notification_logs.
 * Tries WhatsApp (approved authentication template), then SMS. Returns the channel that worked, or null.
 */
export async function sendOtp(phone: string, code: string, lang: string): Promise<Channel | null> {
  const wa = await sendWhatsApp({
    clinicId: '',
    template: 'otp',
    phone,
    text: `Your verification code is ${code}. It expires in 5 minutes.`,
    waTemplate: { name: WA_TEMPLATES.otp, lang, params: [code], copyCode: code },
  }).catch((e): SendResult => ({ ok: false, error: e instanceof Error ? e.message : 'unknown error' }));
  if (wa.ok) return 'whatsapp';

  const sms = await sendSms({ clinicId: '', template: 'otp', phone, text: `Your verification code is ${code}.` })
    .catch((e): SendResult => ({ ok: false, error: e instanceof Error ? e.message : 'unknown error' }));
  if (sms.ok) return 'sms';

  console.error('[otp] delivery failed', { whatsapp: wa.error, sms: sms.error });
  return null;
}
