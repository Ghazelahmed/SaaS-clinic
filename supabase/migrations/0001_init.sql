-- 0001_init.sql
-- Clinic & Dental Appointment SaaS: schema, RLS, double-booking prevention, queue numbering, seed data.
-- Target: Supabase (PostgreSQL 15+).

create extension if not exists btree_gist;   -- needed for exclusion constraint on (doctor_id, tstzrange)

-- =========================================================
-- ENUMS
-- =========================================================
create type appointment_status as enum ('scheduled', 'checked_in', 'in_consultation', 'completed', 'canceled', 'no_show');
create type appointment_source as enum ('online', 'walk_in', 'staff', 'follow_up');
create type queue_priority     as enum ('normal', 'urgent');
create type queue_status       as enum ('waiting', 'called', 'in_consultation', 'completed', 'no_show', 'canceled');
create type waitlist_status    as enum ('waiting', 'offered', 'claimed', 'expired', 'removed');
create type notify_channel     as enum ('whatsapp', 'email', 'sms');
create type notify_status      as enum ('queued', 'sent', 'delivered', 'failed');

-- =========================================================
-- TENANCY
-- =========================================================
create table clinics (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name        text not null,
  logo_url    text,
  timezone    text not null default 'Europe/Paris',
  phone       text,
  -- Display and booking options set from the admin panel. Missing keys use app defaults.
  settings    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

-- Staff (receptionists, doctors, admins) are linked to Supabase auth users.
create table staff_members (
  user_id    uuid not null references auth.users(id) on delete cascade,
  clinic_id  uuid not null references clinics(id) on delete cascade,
  role       text not null default 'receptionist' check (role in ('owner', 'admin', 'receptionist', 'doctor')),
  primary key (user_id, clinic_id)
);

-- =========================================================
-- CATALOGUE
-- =========================================================
create table departments (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  name        text not null,
  code        char(1) not null,                 -- prefix for queue numbers, e.g. D-014
  unique (clinic_id, name),
  unique (clinic_id, code),
  unique (id, clinic_id)
);

create table doctors (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references clinics(id) on delete cascade,
  department_id  uuid not null,
  full_name      text not null,
  room           text,
  -- Local clinic time. Keys: 0 = Sunday ... 6 = Saturday. Values: [start, end] pairs.
  -- Example: {"1": [["09:00","13:00"],["14:00","18:00"]]}
  working_hours  jsonb not null default '{}'::jsonb,
  slot_minutes   int not null default 15 check (slot_minutes between 5 and 60),
  active         boolean not null default true,
  unique (id, clinic_id),
  foreign key (department_id, clinic_id) references departments (id, clinic_id) on delete restrict
);

create table services (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null references clinics(id) on delete cascade,
  department_id    uuid not null,
  name             text not null,
  duration_minutes int not null check (duration_minutes > 0),
  price_cents      int not null default 0 check (price_cents >= 0),
  currency         char(3) not null default 'EUR',
  active           boolean not null default true,
  unique (id, clinic_id),
  foreign key (department_id, clinic_id) references departments (id, clinic_id) on delete cascade
);

-- =========================================================
-- BOOKINGS
-- =========================================================
-- Patients are identified per booking (name + phone), no password accounts.
create table appointments (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null references clinics(id) on delete cascade,
  doctor_id     uuid not null,
  service_id    uuid not null,
  patient_name  text not null check (length(trim(patient_name)) > 0),
  patient_phone text not null check (patient_phone ~ '^\+[1-9][0-9]{6,14}$'),  -- E.164
  notes         text,
  source        appointment_source not null default 'online',
  status        appointment_status not null default 'scheduled',
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  created_at    timestamptz not null default now(),
  check (ends_at > starts_at),
  foreign key (doctor_id, clinic_id)  references doctors (id, clinic_id)  on delete restrict,
  foreign key (service_id, clinic_id) references services (id, clinic_id) on delete restrict,
  -- Double-booking is impossible at the database level. Canceled / no-show slots are released.
  constraint appointments_no_doctor_overlap exclude using gist (
    doctor_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status not in ('canceled', 'no_show'))
);

create index appointments_clinic_start_idx on appointments (clinic_id, starts_at);

create table waitlist (
  id                  uuid primary key default gen_random_uuid(),
  clinic_id           uuid not null references clinics(id) on delete cascade,
  doctor_id           uuid not null,
  service_id          uuid not null,
  patient_name        text not null,
  patient_phone       text not null check (patient_phone ~ '^\+[1-9][0-9]{6,14}$'),
  preferred_date      date not null,
  status              waitlist_status not null default 'waiting',
  offered_slot_start  timestamptz,
  offer_expires_at    timestamptz,
  created_at          timestamptz not null default now(),
  foreign key (doctor_id, clinic_id)  references doctors (id, clinic_id)  on delete cascade,
  foreign key (service_id, clinic_id) references services (id, clinic_id) on delete cascade
);

create index waitlist_fill_idx on waitlist (doctor_id, preferred_date, status, created_at);

-- =========================================================
-- LIVE QUEUE
-- =========================================================
-- Atomic per-department daily counter. Guarantees unique sequence numbers under concurrency.
create table queue_counters (
  department_id  uuid not null references departments (id) on delete cascade,
  issued_on      date not null,
  last_no        int not null default 0,
  primary key (department_id, issued_on)
);

create or replace function public.issue_queue_number(
  p_department uuid,
  p_day date default ((now() at time zone 'Europe/Paris')::date)
) returns int
language sql
volatile
as $$
  insert into queue_counters (department_id, issued_on, last_no)
  values (p_department, p_day, 1)
  on conflict (department_id, issued_on)
  do update set last_no = queue_counters.last_no + 1
  returning last_no;
$$;

create table queue_tickets (
  id                       uuid primary key default gen_random_uuid(),
  clinic_id                uuid not null references clinics(id) on delete cascade,
  department_id            uuid not null,
  doctor_id                uuid,
  appointment_id           uuid references appointments(id) on delete set null,
  issued_on                date not null default ((now() at time zone 'Europe/Paris')::date),
  sequence_no              int not null check (sequence_no > 0),
  queue_code               text not null,                       -- e.g. D-014, built by the app
  patient_name             text not null,
  patient_phone           text not null,
  priority                 queue_priority not null default 'normal',
  status                   queue_status not null default 'waiting',
  estimated_wait_minutes   int,
  called_at                timestamptz,
  completed_at             timestamptz,
  created_at               timestamptz not null default now(),
  unique (department_id, issued_on, sequence_no),
  unique (clinic_id, queue_code, issued_on),
  foreign key (department_id, clinic_id) references departments (id, clinic_id) on delete restrict,
  foreign key (doctor_id, clinic_id)     references doctors (id, clinic_id)     on delete set null
);

create index queue_live_idx on queue_tickets (clinic_id, issued_on, status);

-- =========================================================
-- NOTIFICATIONS
-- =========================================================
create table notification_logs (
  id                  uuid primary key default gen_random_uuid(),
  clinic_id           uuid not null references clinics(id) on delete cascade,
  appointment_id      uuid references appointments(id) on delete set null,
  waitlist_id         uuid references waitlist(id) on delete set null,
  channel             notify_channel not null,
  template            text not null,
  recipient           text not null,
  status              notify_status not null default 'queued',
  provider_message_id text,
  error               text,
  created_at          timestamptz not null default now()
);

-- =========================================================
-- ROW-LEVEL SECURITY
-- =========================================================
create or replace function public.is_staff(p_clinic uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from staff_members s
    where s.user_id = auth.uid() and s.clinic_id = p_clinic
  );
$$;

alter table clinics        enable row level security;
alter table staff_members  enable row level security;

create policy clinics_public_read on clinics
  for select to anon, authenticated using (true);
create policy clinics_staff_update on clinics
  for update to authenticated using (is_staff(id)) with check (is_staff(id));
create policy staff_members_self_read on staff_members
  for select to authenticated using (user_id = auth.uid());

-- Public catalogue (booking wizard reads these with the anon key).
alter table departments enable row level security;
alter table doctors     enable row level security;
alter table services    enable row level security;

create policy departments_public_read on departments
  for select to anon, authenticated using (true);
create policy doctors_public_read on doctors
  for select to anon, authenticated using (active);
create policy services_public_read on services
  for select to anon, authenticated using (active);

-- Tenant-private tables: staff of that clinic only. Public writes go through
-- server routes that use the service-role key (bypasses RLS by design).
do $$
declare t text;
begin
  foreach t in array array[
    'departments', 'doctors', 'services',
    'appointments', 'waitlist', 'queue_tickets', 'notification_logs'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy staff_all on %I for all to authenticated using (is_staff(clinic_id)) with check (is_staff(clinic_id))',
      t
    );
  end loop;
end $$;

alter table queue_counters enable row level security;
create policy queue_counters_staff on queue_counters
  for all to authenticated
  using (exists (select 1 from departments d where d.id = department_id and is_staff(d.clinic_id)))
  with check (exists (select 1 from departments d where d.id = department_id and is_staff(d.clinic_id)));

-- TV display: queue numbers only. No patient names, no phone numbers.
create or replace view public.tv_queue
with (security_invoker = false) as
select
  q.id,
  q.clinic_id,
  q.department_id,
  q.doctor_id,
  q.queue_code,
  q.priority,
  q.status,
  q.sequence_no,
  q.estimated_wait_minutes,
  q.called_at
from queue_tickets q
where q.issued_on = ((now() at time zone 'Europe/Paris')::date)
  and q.status in ('waiting', 'called', 'in_consultation');

grant select on public.tv_queue to anon, authenticated;

-- Realtime (Supabase only): push queue and appointment changes to dashboards and the TV.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.queue_tickets, public.appointments;
  end if;
end $$;

-- =========================================================
-- SEED DATA
-- 1 polyclinic, 3 departments, 4 doctors, services, sample bookings and a live queue.
-- Appointments and queue are dated 2026-12-14 (a Monday). Change the date to suit.
-- =========================================================
insert into clinics (id, slug, name, timezone, phone) values
  ('00000000-0000-4000-8000-000000000001', 'atlas-polyclinic', 'Atlas Polyclinic', 'Europe/Paris', '+33100000000');

insert into departments (id, clinic_id, name, code) values
  ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000001', 'Dentistry',       'D'),
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-000000000001', 'General Medicine', 'G'),
  ('00000000-0000-4000-8000-0000000000d3', '00000000-0000-4000-8000-000000000001', 'Dermatology',      'S');

insert into doctors (id, clinic_id, department_id, full_name, room, working_hours, slot_minutes) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d1',
   'Dr. Sara Benali',  'Dental 1',
   '{"1":[["09:00","13:00"],["14:00","18:00"]],"2":[["09:00","13:00"],["14:00","18:00"]],"3":[["09:00","13:00"],["14:00","18:00"]],"4":[["09:00","13:00"],["14:00","18:00"]],"5":[["09:00","13:00"]]}', 15),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d1',
   'Dr. Karim Haddad', 'Dental 2',
   '{"1":[["10:00","18:00"]],"2":[["10:00","18:00"]],"3":[["10:00","18:00"]],"4":[["10:00","18:00"]],"6":[["09:00","12:00"]]}', 15),
  ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d2',
   'Dr. Amine Boudiaf', 'Room 101',
   '{"1":[["08:30","12:30"],["14:00","17:30"]],"2":[["08:30","12:30"],["14:00","17:30"]],"3":[["08:30","12:30"],["14:00","17:30"]],"4":[["08:30","12:30"],["14:00","17:30"]],"5":[["08:30","12:30"]]}', 10),
  ('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d3',
   'Dr. Lina Mansouri', 'Derm 3',
   '{"1":[["09:00","13:00"],["15:00","18:00"]],"3":[["09:00","13:00"],["15:00","18:00"]],"5":[["09:00","12:00"]]}', 10);

insert into services (id, clinic_id, department_id, name, duration_minutes, price_cents) values
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d1', 'Dental Cleaning', 30, 4000),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d1', 'Root Canal',      60, 18000),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d1', 'Filling',        45, 9000),
  ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d2', 'General Consultation', 20, 3000),
  ('00000000-0000-4000-8000-0000000000b5', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d2', 'Annual Check-up',     40, 8000),
  ('00000000-0000-4000-8000-0000000000b6', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d3', 'Skin Consultation',  20, 5000),
  ('00000000-0000-4000-8000-0000000000b7', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d3', 'Mole Removal',        30, 12000);

insert into appointments (id, clinic_id, doctor_id, service_id, patient_name, patient_phone, source, status, starts_at, ends_at) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1',
   'Yasmine Kaci',   '+213550000001', 'online',  'scheduled', '2026-12-14 09:00+01', '2026-12-14 09:30+01'),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b2',
   'Mehdi Rahal',    '+213550000002', 'online',  'scheduled', '2026-12-14 10:00+01', '2026-12-14 11:00+01'),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b3',
   'Samir Toumi',    '+213550000003', 'walk_in', 'checked_in', '2026-12-14 10:00+01', '2026-12-14 10:45+01'),
  ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b1',
   'Nadia Lounis',   '+213550000004', 'online',  'canceled',  '2026-12-14 11:00+01', '2026-12-14 11:30+01'),
  ('00000000-0000-4000-8000-0000000000e5', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b4',
   'Omar Bensaid',   '+213550000005', 'walk_in', 'in_consultation', '2026-12-14 09:00+01', '2026-12-14 09:20+01'),
  ('00000000-0000-4000-8000-0000000000e6', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000b6',
   'Rania Mesbah',   '+213550000006', 'online',  'scheduled', '2026-12-14 10:00+01', '2026-12-14 10:20+01');

-- Live queue for the same day. Counters must match the highest issued number.
insert into queue_counters (department_id, issued_on, last_no) values
  ('00000000-0000-4000-8000-0000000000d1', '2026-12-14', 16),
  ('00000000-0000-4000-8000-0000000000d2', '2026-12-14', 7),
  ('00000000-0000-4000-8000-0000000000d3', '2026-12-14', 3);

insert into queue_tickets (clinic_id, department_id, doctor_id, appointment_id, issued_on, sequence_no, queue_code,
                           patient_name, patient_phone, priority, status, estimated_wait_minutes, called_at) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000e3',
   '2026-12-14', 14, 'D-014', 'Samir Toumi', '+213550000003', 'normal', 'in_consultation', 0, now()),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000a1', null,
   '2026-12-14', 15, 'D-015', 'Lydia Ferhat', '+213550000007', 'urgent', 'waiting', 15, null),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d1', null, null,
   '2026-12-14', 16, 'D-016', 'Nadia Lounis', '+213550000004', 'normal', 'waiting', 30, null),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000e5',
   '2026-12-14', 7, 'G-007', 'Omar Bensaid', '+213550000005', 'normal', 'called', 0, now()),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000d3', '00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000e6',
   '2026-12-14', 3, 'S-003', 'Rania Mesbah', '+213550000006', 'normal', 'waiting', 20, null);

insert into waitlist (clinic_id, doctor_id, service_id, patient_name, patient_phone, preferred_date, status, created_at) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1',
   'Karim Dahmani', '+213550000008', '2026-12-14', 'waiting', now() - interval '20 minutes'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b2',
   'Amina Saidi',   '+213550000009', '2026-12-14', 'waiting', now() - interval '10 minutes');

insert into notification_logs (clinic_id, appointment_id, channel, template, recipient, status) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000e1', 'whatsapp', 'booking_confirmation', '+213550000001', 'delivered');
