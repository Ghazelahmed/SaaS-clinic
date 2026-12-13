-- 0004: OTP delivery limits, appointment reminders.
-- Apply after 0003_doctor_scope.sql.

-- Requester IP on each OTP request, for the per-IP limit.
alter table otp_requests add column if not exists ip text;
create index if not exists otp_requests_ip_time_idx on otp_requests (ip, created_at);

-- Wrong-code counter per issued OTP. Keyed by a hash of the token, never the token itself.
create table if not exists otp_attempts (
  token_hash  text primary key,
  attempts    int not null default 0,
  created_at  timestamptz not null default now()
);
alter table otp_attempts enable row level security;

-- Reminder sent for an appointment, so each one is reminded once.
alter table appointments add column if not exists reminded_at timestamptz;
create index if not exists appointments_reminder_idx on appointments (starts_at) where reminded_at is null;
