# Clinic & Dental Appointment SaaS

Next.js (App Router) + TypeScript + Tailwind v4 + Lucide + Supabase (PostgreSQL).

## Setup

1. Create a Supabase project. Run `supabase/migrations/0001_init.sql`, then `0002_auth_tracking_security.sql`, in the SQL editor.
   0001 creates the schema, RLS policies, the double-booking guard and seed data for "Atlas Polyclinic".
   0002 adds patient language, the OTP and webhook tables, and Realtime on `queue_tickets`.
   0003 links doctor logins to their doctor record.
   0004 adds OTP delivery limits (per IP, attempt counter) and appointment reminders.
   0005 adds the atomic OTP counter (`otp_register_attempt`) and the patient language on waitlist entries.
2. Copy `.env.example` to `.env.local` and fill in the Supabase URL, anon key and service role key. Also set `CRON_SECRET` (a long random string) for the reminder job.
3. Create each staff member's login: Supabase dashboard → Authentication → Users → Add user (email and password). Then link them to a clinic:
   ```sql
   insert into staff_members (user_id, clinic_id, role)
   values ('<auth user id>', (select id from clinics where slug = 'atlas-polyclinic'), 'receptionist');
   ```
   Roles are `owner`, `admin`, `receptionist` and `doctor`. Only `owner` and `admin` can open `/admin/settings`.
   A `doctor` row must also set `doctor_id` to that doctor's record. A doctor can then only call and act on their own patients, and cannot broadcast delays.
4. `npm install`
5. `npm run dev`, then open http://localhost:3000

Checks: `npx tsc --noEmit`, `npm test` (slots, calendar file, translations, display settings), `npm run build`.

## Screens

| Route | Who | What |
|---|---|---|
| `/book/[clinicSlug]` | Patients | Service → doctor and slot → name and phone → 4-digit code → confirmation with `.ics` |
| `/dashboard/reception?clinic=` | Staff | Per-doctor timeline, Check in / Cancel, Broadcast delay +15m / +30m, 10-second walk-in, 80mm thermal ticket with QR, live queue (Call, Arrived, Complete, No-show) |
| `/dashboard/doctor?clinic=&doctor=` | Doctor | Current patient, Start / Complete / No-show, Call next patient (updates lobby TV and sends WhatsApp) |
| `/tv/[clinicSlug]` | Lobby screen | Now serving (with voice announcement), up next per department. Queue numbers only, no patient names |
| `/admin/clinic?clinic=` | Owner, admin | Add and edit doctors (name, room, department, slot length, active, working hours by day) and services (name, department, duration, price, currency, active) |
| `/manage/[clinicSlug]` | Patients | See upcoming visits (verified by a code) and cancel one, under the same rule as WhatsApp. To change a time, cancel and book again |
| `/waitlist/[clinicSlug]` | Patients | Join the waitlist for a doctor, service and day when no slot is free. Verified by a code |
| `/admin/settings?clinic=` | Owner, admin | Choose what each screen shows: TV fields, booking options and notice window, reception phone and wait display |
| `/track/[id]` | Patients | Opened from the QR code on a printed ticket: number, status, people ahead, estimated wait. No names or phone numbers |

## How the core rules work

- **No double-booking.** `appointments_no_doctor_overlap` is a Postgres exclusion constraint. Canceled and no-show bookings release their slot. The app also rechecks availability before inserting, and maps a conflict to HTTP 409.
- **Availability** (`lib/slots.ts`): working hours in clinic-local time, a service must fit inside a window, existing bookings block overlaps, and a 30-minute lead time applies.
- **Cancel → waitlist** (`lib/bookings.ts`): the freed slot is offered to the first three waiting patients for that doctor, service and date, with a 30-minute expiry. The first to tap Claim gets it. The others go back to waiting.
- **WhatsApp webhook** (`/api/webhooks/whatsapp`): verifies Meta's signature and handles `CONFIRM`, `CANCEL` and `CLAIM` button replies. Confirm and cancel work only on the visit day in the clinic's time zone, and only until 3 hours before the start (`lib/wa-window.ts`). Outside that window the patient gets a message to call the clinic.
- **Notifications** (`lib/notify.ts`): WhatsApp, then email, then SMS. Every attempt is written to `notification_logs`.
- **Queue numbers**: `issue_queue_number()` is an atomic per-department daily counter, so codes like `D-014` never collide.
- **TV privacy**: the TV reads the `tv_queue` view, which shows queue numbers only. Patient names and phone numbers never reach the TV.
- **Staff access**: every staff API route checks the caller's Supabase login and their `staff_members` row for that clinic (`lib/auth.ts`). The service-role key bypasses RLS, so this check is what keeps one clinic's staff out of another clinic's data.
- **Patient language**: the language chosen on the booking page is stored on the appointment. WhatsApp replies and the tracking page use it.

## WhatsApp templates

Messages the clinic starts (the OTP code, booking confirmation, waitlist offer, delay notice, reminder) must be approved Meta templates. Create them in Meta Business Manager, then set these in the environment. Defaults are the names shown here.

| Env var | Default name | Category | Body parameters, in order |
|---|---|---|---|
| `WA_TEMPLATE_OTP` | `otp_code` | Authentication | `{{1}}` the 4-digit code. Add the **copy code** button. |
| `WA_TEMPLATE_CONFIRMATION` | `booking_confirmation` | Utility | `{{1}}` patient name, `{{2}}` service, `{{3}}` doctor, `{{4}}` date and time, `{{5}}` clinic. Add two quick-reply buttons. |
| `WA_TEMPLATE_REMINDER` | `appointment_reminder` | Utility | `{{1}}` name, `{{2}}` service, `{{3}}` doctor, `{{4}}` date and time, `{{5}}` clinic. Add two quick-reply buttons. |
| `WA_TEMPLATE_WAITLIST` | `waitlist_offer` | Utility | `{{1}}` name, `{{2}}` clinic, `{{3}}` date and time, `{{4}}` minutes to claim. Add one quick-reply button. |
| `WA_TEMPLATE_DELAY` | `delay_notice` | Utility | `{{1}}` name, `{{2}}` doctor, `{{3}}` minutes late. |

Create each template in English, French and Arabic under the same name (language codes `en`, `fr`, `ar`). The app picks the language saved at booking. Waitlist and delay messages use English, because those records do not store a language.

The payload shape is in `lib/wa-payload.ts` and follows Meta's Cloud API docs. Check it against the current docs before go-live, because Meta changes these details.

**Production never fakes a send.** If WhatsApp, email or SMS credentials are missing, the send fails, and the failure is logged in `notification_logs`. Outside production the same missing credentials return a mock success so the flow can run locally.

## Reminders

`GET /api/cron/reminders` sends the reminder for every scheduled visit starting within 24 hours that has not been reminded yet. It needs `Authorization: Bearer <CRON_SECRET>`. Schedule it hourly with your host's cron, for example:

```
0 * * * *  curl -s -H "Authorization: Bearer $CRON_SECRET" https://<your-site>/api/cron/reminders
```

Without `CRON_SECRET` the endpoint returns 503. A wrong secret returns 401.

## OTP

- A code is sent by WhatsApp (the OTP template), then SMS. If neither delivers, the booking fails with 503 and no token is issued.
- Limits: 5 codes per phone per 10 minutes, and 20 per IP per 10 minutes. The IP comes from `X-Forwarded-For`, so the host must set that header, and nothing else may be able to spoof it.
- Each code allows 5 wrong guesses, then it is locked until it expires (5 minutes).
- SMS is still a placeholder: `lib/notify.ts` has no SMS provider. Production SMS fails until one is added.

## Waitlist

Patients join at `/waitlist/<clinic-slug>`. They verify their WhatsApp number with a code, then the entry is saved with their language. When a slot opens, the next waiting patients (up to 3, first come first served) get a WhatsApp offer that lasts 30 minutes. Joining twice for the same doctor, service and day returns the existing entry.

## Managing visits on the web

`/manage/<clinic-slug>` lists a patient's upcoming visits after they verify their number with a code. A patient can cancel a visit only on the visit day, up to 3 hours before it (the same rule as WhatsApp, in `lib/wa-window.ts`). Rescheduling is cancel and book again. Each code allows 5 attempts in total, and every action on the page uses an attempt, so a patient who cancels several visits with one code may need a new code.

The booking screen shows a "Notify me if a slot opens" link when a day has no free times.

## Public demo deployment

To let people try the booking, manage and waitlist pages on a public test site, set `DEMO_SHOW_CODES=true` on that deployment only. The verification code then appears on screen, as it does in development. Use a separate Supabase project with fake data. **Never set this on a deployment that holds real patients.** Without it, production sends codes only by WhatsApp or SMS.

## Patient data deletion

Owners and admins delete a patient's personal data on `/admin/clinic`, or through `POST /api/admin/patients/delete` with `{clinic, phone, confirm: "DELETE"}`. The name, phone and notes are removed from that patient's visits and waitlist entries at the clinic, the phone is removed from the message logs, and the phone's code requests are deleted. Visit records stay, so the clinic's history still adds up. Deletion is refused while the patient has upcoming visits, so cancel them first.

Deletion does not reach the WhatsApp provider's own records, or other clinics' records for the same patient. Those need their own requests.

## Working hours format

Hours are typed per day as `HH:MM-HH:MM`, separated by commas, for example `09:00-13:00, 14:00-18:00`. An empty day means closed. Ranges must end after they start and must not overlap. The rules are in `lib/catalogue.ts`.

## Display settings

Each clinic's options live in `clinics.settings` (jsonb). Defaults and input cleaning are in `lib/settings.ts`. The server filters hidden fields before they leave the API, so a hidden doctor name never reaches the TV browser.

## Before production

These are deliberate gaps. Do not ship without them.

- **Staff sign-in screens are English only.** The sign-in form and the admin panel are not translated yet. The reception and doctor screens are.
- **WhatsApp templates are coded but not yet approved or tested.** Create the templates in Meta (see "WhatsApp templates") and check the payloads against Meta's current docs.
- **Realtime.** Reception and doctor screens poll every 5 seconds, and the TV polls every 4 seconds. `queue_tickets` is in the Realtime publication (0002), but no client subscribes yet. Add subscriptions and keep polling as the fallback.
- **Staff tokens in the browser.** Sessions are kept in `sessionStorage`, which lasts for one tab. Any script that runs on these pages can read the token, so keep third-party scripts off the staff screens.
- **OTP hardening.** Codes are signed, with a 5-minute expiry, a limit of 5 attempts per code (counted in the database in one statement), and per-phone and per-IP request limits.
- **WhatsApp de-duplication.** Each message id is stored in `webhook_events`, so a redelivered message is skipped.
- **Not built yet:** the doctor's visit-history drawer and follow-up booking button. The waitlist join page is in place, but its text is only translated into the booking screen's languages, and the admin catalogue screen is English only.
- **Estimated wait** uses a fixed 15 minutes per patient, on both the tracking page and the TV. Replace it with measured averages.
- **Timezone.** The SQL defaults and seed assume Europe/Paris. Clinics elsewhere need their own timezone on the `clinics` row, and the queue day must follow it.

## Verification so far

- Unit tests (`npm test`): 39 passing, including the WhatsApp reply window and template payloads, covering slots, calendar file, translations and display settings, covering DST conversion, closed days, overlap edges, lead time, and calendar escaping.
- Migrations 0001 and 0002 ran cleanly on PostgreSQL 16 with stubs for Supabase's `auth` schema and publication.
- `tsc --noEmit` and `next build` pass.
- Against a built server: staff routes return 401 without a login and 401 for a bad token. The tracking API returns 404 for a malformed id. The tracking page renders.
- Not yet exercised: a live Supabase project (sign-in, the staff_members check, and the clinic-scope check all need a real project), live WhatsApp, and a real printer.
