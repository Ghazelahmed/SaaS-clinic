-- One calendar feed per patient and clinic. The patient's calendar app subscribes to the feed,
-- so upcoming visits, moves and cancellations reach their phone or computer without any messages.
create table if not exists calendar_feeds (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null references clinics(id) on delete cascade,
  phone            text not null,
  token            text not null unique check (token ~ '^[a-f0-9]{48}$'),
  reminder_minutes int not null default 60 check (reminder_minutes in (0, 30, 60, 120, 1440)),
  created_at       timestamptz not null default now(),
  unique (clinic_id, phone)
);
alter table calendar_feeds enable row level security;
