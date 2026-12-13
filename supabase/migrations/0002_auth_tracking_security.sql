-- 0002: patient language, OTP rate limiting, webhook de-duplication.
-- Apply after 0001_init.sql.

-- Language the patient chose at booking. WhatsApp messages follow it.
alter table appointments
  add column if not exists locale text not null default 'en' check (locale in ('en', 'fr', 'ar'));

-- Every OTP request is logged here. The API counts recent rows per phone number.
create table if not exists otp_requests (
  id          bigserial primary key,
  phone       text not null,
  created_at  timestamptz not null default now()
);
create index if not exists otp_requests_phone_time_idx on otp_requests (phone, created_at);

-- Meta message ids already processed. A redelivered webhook is ignored.
create table if not exists webhook_events (
  id           text primary key,
  received_at  timestamptz not null default now()
);

-- Server-only tables: RLS on with no policies means only the service role can touch them.
alter table otp_requests enable row level security;
alter table webhook_events enable row level security;

-- Realtime for the reception board. Staff see only their clinic's rows through the existing staff_all policies.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.queue_tickets;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
