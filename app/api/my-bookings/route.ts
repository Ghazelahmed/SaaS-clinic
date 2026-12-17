import { normalizePhone } from '@/lib/phone';
import { NextResponse } from 'next/server';
import { handleError, noStore } from '@/lib/http';
import { db, getClinicBySlug } from '@/lib/supabase';
import { BookingError, cancelAppointment, freeSlotsForVisit, rescheduleAppointment } from '@/lib/bookings';
import { checkOtp } from '@/lib/otp';
import { buildPatientLedger } from '@/lib/patient-ledger';
import { getFeed, setFeedReminder } from '@/lib/calendar-feed';
import { isReminderMinutes } from '@/lib/calendar-reminders';
import { sanitizeSettings } from '@/lib/settings';
import { isBeyondChangeCutoff, isWithinReplyWindow, REPLY_CUTOFF_HOURS } from '@/lib/wa-window';

export const dynamic = 'force-dynamic';

/** Embedded relations come back as arrays in the type, but each is one row. */
function one<T>(v: T | T[] | null | undefined): T | undefined {
  return Array.isArray(v) ? v[0] : (v ?? undefined);
}

/**
 * Patients manage their own upcoming visits. Every call is verified with a code sent to the phone.
 * action "list": upcoming visits for the phone.
 * action "cancel": cancels one visit, only on the visit day, until 3 hours before.
 */
export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => null);
    if (!b) return NextResponse.json({ error: 'invalid' }, { status: 400, headers: noStore });

    const clinic = await getClinicBySlug(String(b.clinic ?? ''));
    if (!clinic) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });

    const phone = normalizePhone(String(b.patientPhone ?? ''));
    if (!phone) {
      return NextResponse.json({ error: 'invalid', message: 'Phone must be E.164' }, { status: 400, headers: noStore });
    }

    const otp = await checkOtp(String(b.otpToken ?? ''), phone, String(b.otpCode ?? ''));
    if (otp === 'locked') {
      return NextResponse.json({ error: 'otp_locked', message: 'Too many wrong codes. Request a new code.' }, { status: 429, headers: noStore });
    }
    if (otp === 'wrong') {
      return NextResponse.json({ error: 'otp_invalid', message: 'Code is wrong or expired' }, { status: 401, headers: noStore });
    }

    const now = new Date();
    if (b.action === 'list') {
      const { data, error } = await db()
        .from('appointments')
        .select('id, starts_at, services(name, name_fr, name_ar), doctors(full_name)')
        .eq('clinic_id', clinic.id)
        .eq('patient_phone', phone)
        .eq('status', 'scheduled')
        .gte('starts_at', now.toISOString())
        .order('starts_at')
        .limit(20);
      if (error) throw error;
      const visits = (data ?? []).map((a) => ({
        id: a.id,
        startsAt: a.starts_at,
        service: one(a.services as unknown as { name: string; name_fr?: string | null; name_ar?: string | null } | { name: string; name_fr?: string | null; name_ar?: string | null }[] | null)?.name ?? '',
        service_fr: one(a.services as unknown as { name: string; name_fr?: string | null; name_ar?: string | null } | { name: string; name_fr?: string | null; name_ar?: string | null }[] | null)?.name_fr ?? null,
        service_ar: one(a.services as unknown as { name: string; name_fr?: string | null; name_ar?: string | null } | { name: string; name_fr?: string | null; name_ar?: string | null }[] | null)?.name_ar ?? null,
        doctor: one(a.doctors as unknown as { full_name: string } | { full_name: string }[] | null)?.full_name ?? '',
        cancelable: isWithinReplyWindow(new Date(a.starts_at), now, clinic.timezone),
        changeable: isBeyondChangeCutoff(new Date(a.starts_at), now),
      }));
      return NextResponse.json({ visits, cutoffHours: REPLY_CUTOFF_HOURS }, { headers: noStore });
    }

    if (b.action === 'cancel') {
      const id = String(b.appointmentId ?? '');
      const { data: appt, error } = await db()
        .from('appointments').select('id, starts_at, status')
        .eq('id', id).eq('clinic_id', clinic.id).eq('patient_phone', phone).maybeSingle();
      if (error) throw error;
      if (!appt) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
      if (!isWithinReplyWindow(new Date(appt.starts_at), now, clinic.timezone)) {
        return NextResponse.json(
          { error: 'too_late', message: 'You can cancel only on the day of the visit, up to 3 hours before it. Please call the clinic.' },
          { status: 409, headers: noStore },
        );
      }
      const { offered } = await cancelAppointment(clinic.id, id);
      return NextResponse.json({ canceled: true, offered }, { headers: noStore });
    }

    if (b.action === 'calendar' || b.action === 'set-reminder') {
      // Calendar subscription for this patient. "set-reminder" changes how long before each visit they are reminded.
      if (b.action === 'set-reminder' && !isReminderMinutes(b.minutes)) {
        return NextResponse.json({ error: 'invalid', message: 'Choose a reminder time from the list' }, { status: 400, headers: noStore });
      }
      const feed = b.action === 'set-reminder'
        ? await setFeedReminder(clinic.id, phone, b.minutes)
        : await getFeed(clinic.id, phone);
      const { data: row } = await db().from('clinics').select('settings').eq('id', clinic.id).single();
      const enabled = sanitizeSettings(row?.settings).booking.calendarReminders;
      const origin = new URL(req.url).origin;
      return NextResponse.json({
        enabled,
        reminderMinutes: feed.reminder_minutes,
        feedUrl: `${origin}/api/calendar/${feed.token}`,
        subscribeUrl: `${origin.replace(/^https?:/, 'webcal:')}/api/calendar/${feed.token}`,
      }, { headers: noStore });
    }

    if (b.action === 'balance') {
      // The patient's own balance: what they owe or are owed here. Only their own visits, no staff-only details.
      const [ledger, { data: row }] = await Promise.all([
        buildPatientLedger(clinic.id, phone),
        db().from('clinics').select('currency').eq('id', clinic.id).single(),
      ]);
      const me = ledger[0];
      return NextResponse.json({
        currency: (row?.currency as string | undefined) ?? 'DZD',
        owed_cents: me?.owed_cents ?? 0,
        paid_cents: me?.paid_cents ?? 0,
        balance_cents: me?.balance_cents ?? 0,
        visits: (me?.history ?? []).map((v) => ({
          id: v.id,
          startsAt: v.starts_at,
          status: v.status,
          service: v.service,
          doctor: v.doctor,
          owed_cents: v.owed_cents,
          paid_cents: v.paid_cents,
          balance_cents: v.balance_cents,
        })),
      }, { headers: noStore });
    }

    if (b.action === 'history') {
      // Past visits from the last year, newest first. Read only: nothing here changes a booking.
      const since = new Date(now.getTime() - 365 * 864e5).toISOString();
      const { data, error } = await db()
        .from('appointments')
        .select('id, starts_at, status, services(name, name_fr, name_ar), doctors(full_name)')
        .eq('clinic_id', clinic.id)
        .eq('patient_phone', phone)
        .lt('starts_at', now.toISOString())
        .gte('starts_at', since)
        .order('starts_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      const visits = (data ?? []).map((a) => ({
        id: a.id,
        startsAt: a.starts_at,
        status: a.status as string,
        service: one(a.services as unknown as { name: string; name_fr?: string | null; name_ar?: string | null } | { name: string; name_fr?: string | null; name_ar?: string | null }[] | null)?.name ?? '',
        service_fr: one(a.services as unknown as { name: string; name_fr?: string | null; name_ar?: string | null } | { name: string; name_fr?: string | null; name_ar?: string | null }[] | null)?.name_fr ?? null,
        service_ar: one(a.services as unknown as { name: string; name_fr?: string | null; name_ar?: string | null } | { name: string; name_fr?: string | null; name_ar?: string | null }[] | null)?.name_ar ?? null,
        doctor: one(a.doctors as unknown as { full_name: string } | { full_name: string }[] | null)?.full_name ?? '',
      }));
      return NextResponse.json({ visits }, { headers: noStore });
    }

    if (b.action === 'slots' || b.action === 'reschedule') {
      const id = String(b.appointmentId ?? '');
      const { data: appt, error } = await db()
        .from('appointments').select('id, starts_at, status')
        .eq('id', id).eq('clinic_id', clinic.id).eq('patient_phone', phone).maybeSingle();
      if (error) throw error;
      if (!appt || appt.status !== 'scheduled') return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
      if (!isBeyondChangeCutoff(new Date(appt.starts_at), now)) {
        return NextResponse.json(
          { error: 'too_late', message: 'A visit can be changed only up to 3 hours before it starts. Please call the clinic.' },
          { status: 409, headers: noStore },
        );
      }
      try {
        if (b.action === 'slots') {
          return NextResponse.json({ slots: await freeSlotsForVisit(clinic.id, id, typeof b.date === 'string' ? b.date : undefined) }, { headers: noStore });
        }
        const moved = await rescheduleAppointment(clinic.id, id, String(b.startsAt ?? ''));
        return NextResponse.json({ rescheduled: true, startsAt: moved.startsAt }, { headers: noStore });
      } catch (e) {
        if (e instanceof BookingError) return NextResponse.json({ error: e.code, message: e.message }, { status: 409, headers: noStore });
        throw e;
      }
    }

    return NextResponse.json({ error: 'invalid', message: 'Unknown action' }, { status: 400, headers: noStore });
  } catch (e) {
    return handleError(e);
  }
}
