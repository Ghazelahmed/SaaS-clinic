import 'server-only';
import { db } from './supabase';

export type Channel = 'email' | 'sms';

export interface Message {
  clinicId: string;
  appointmentId?: string;
  waitlistId?: string;
  template: string; // internal name for logs, e.g. booking_confirmation, delay_notice
  phone?: string; // E.164
  email?: string;
  text: string; // plain text used for email and SMS
}

interface SendResult {
  ok: boolean;
  providerId?: string;
  error?: string;
}

const IS_PROD = process.env.NODE_ENV === 'production';

/**
 * Production must never pretend a message was sent. Without credentials the send fails and the
 * failure is written to notification_logs. Outside production the mock returns success so the flow can be run.
 */
function notConfigured(what: string): SendResult {
  return IS_PROD ? { ok: false, error: `${what} is not configured` } : { ok: true, providerId: `mock-${what}` };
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
 * Multi-channel fallback: email first, then SMS. Reminders are not sent here: patients add visits to their own calendar.
 * Every attempt is written to notification_logs.
 */
export async function dispatch(m: Message): Promise<{ channel: Channel | null }> {
  const attempts: [Channel, () => Promise<SendResult>][] = [
    ['email', () => sendEmail(m)],
    ['sms', () => sendSms(m)],
  ];

  const reachable: Record<Channel, boolean> = {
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
 * Delivers a one-time code to the patient by SMS. Not tied to a clinic, so it is not written to notification_logs.
 * Returns the channel that worked, or null.
 */
export async function sendOtp(phone: string, code: string): Promise<Channel | null> {
  const sms = await sendSms({ clinicId: '', template: 'otp', phone, text: `Your verification code is ${code}.` })
    .catch((e): SendResult => ({ ok: false, error: e instanceof Error ? e.message : 'unknown error' }));
  if (sms.ok) return 'sms';
  console.error('[otp] delivery failed', { sms: sms.error });
  return null;
}
