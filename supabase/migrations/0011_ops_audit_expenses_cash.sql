-- 0011: activity log, expenses and daily cash closes.

create table if not exists audit_log (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  actor_id    uuid references auth.users(id) on delete set null,
  actor_name  text,
  action      text not null check (length(action) <= 60),
  summary     text not null check (length(summary) <= 300),
  created_at  timestamptz not null default now()
);
create index if not exists audit_log_clinic_idx on audit_log (clinic_id, created_at desc);
alter table audit_log enable row level security;
drop policy if exists staff_read on audit_log;
create policy staff_read on audit_log for select to authenticated using (is_staff(clinic_id));

create table if not exists expenses (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null references clinics(id) on delete cascade,
  expense_date  date not null,
  category      text not null check (category in ('rent', 'salaries', 'supplies', 'utilities', 'equipment', 'other')),
  amount_cents  int not null check (amount_cents > 0),
  note          text check (note is null or length(note) <= 200),
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists expenses_clinic_date_idx on expenses (clinic_id, expense_date);
alter table expenses enable row level security;
drop policy if exists staff_all on expenses;
create policy staff_all on expenses for all to authenticated using (is_staff(clinic_id)) with check (is_staff(clinic_id));

create table if not exists cash_closes (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references clinics(id) on delete cascade,
  closed_on       date not null,
  cashier_id      uuid references auth.users(id) on delete set null,
  cashier_name    text,
  expected_cents  int not null check (expected_cents >= 0),
  counted_cents   int not null check (counted_cents >= 0),
  note            text check (note is null or length(note) <= 200),
  created_at      timestamptz not null default now()
);
create index if not exists cash_closes_clinic_idx on cash_closes (clinic_id, closed_on);
alter table cash_closes enable row level security;
drop policy if exists staff_read on cash_closes;
create policy staff_read on cash_closes for select to authenticated using (is_staff(clinic_id));
