-- 0007: doctor absences for a given day, managed from the admin dashboard.
create table doctor_absences (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references clinics(id) on delete cascade,
  doctor_id    uuid not null,
  absence_date date not null,
  reason       text check (reason is null or length(reason) <= 120),
  created_at   timestamptz not null default now(),
  foreign key (doctor_id, clinic_id) references doctors (id, clinic_id) on delete cascade,
  unique (clinic_id, doctor_id, absence_date)
);

alter table doctor_absences enable row level security;
create policy staff_all on doctor_absences for all to authenticated
  using (is_staff(clinic_id)) with check (is_staff(clinic_id));
