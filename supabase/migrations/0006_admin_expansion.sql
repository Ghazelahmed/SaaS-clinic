-- 0006: staff without a login, doctor specialities, recorded payments.
-- Run after 0005. Safe to run once.

-- ---------- Staff: a person can exist before they have a login ----------
alter table staff_members add column if not exists id uuid default gen_random_uuid();
alter table staff_members add column if not exists full_name text;
update staff_members set id = gen_random_uuid() where id is null;
alter table staff_members drop constraint if exists staff_members_pkey;
alter table staff_members alter column id set not null;
alter table staff_members alter column user_id drop not null;
alter table staff_members add primary key (id);
alter table staff_members add constraint staff_members_user_clinic_key unique (user_id, clinic_id);
alter table staff_members add constraint staff_needs_name_or_login
  check (user_id is not null or length(trim(coalesce(full_name, ''))) > 0);

-- ---------- Doctors: speciality ----------
alter table doctors add column if not exists speciality text
  check (speciality is null or length(speciality) <= 80);

-- ---------- Payments recorded per visit ----------
create type payment_method as enum ('cash', 'card', 'transfer', 'cheque', 'other');

alter table appointments add constraint appointments_id_clinic_key unique (id, clinic_id);

create table payments (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references clinics(id) on delete cascade,
  appointment_id uuid not null,
  amount_cents   int not null check (amount_cents > 0),
  method         payment_method not null default 'cash',
  paid_at        timestamptz not null default now(),
  recorded_by    uuid references auth.users(id) on delete set null,
  note           text check (note is null or length(note) <= 200),
  foreign key (appointment_id, clinic_id) references appointments (id, clinic_id) on delete cascade
);
create index payments_clinic_paid_idx on payments (clinic_id, paid_at);
create index payments_appointment_idx on payments (appointment_id);

alter table payments enable row level security;
create policy staff_all on payments for all to authenticated
  using (is_staff(clinic_id)) with check (is_staff(clinic_id));
