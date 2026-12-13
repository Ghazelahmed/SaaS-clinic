-- 0005: atomic OTP attempt counter, patient language on waitlist entries.
-- Apply after 0004_delivery_limits_reminders.sql.

-- Adds one attempt and returns the new count, in a single statement, so simultaneous guesses cannot race.
create or replace function otp_register_attempt(p_hash text)
returns int
language sql
security definer
set search_path = public
as $$
  insert into otp_attempts (token_hash, attempts)
  values (p_hash, 1)
  on conflict (token_hash) do update set attempts = otp_attempts.attempts + 1
  returning attempts;
$$;

revoke all on function otp_register_attempt(text) from public, anon, authenticated;

-- Waitlist entries keep the patient's language, so offers are sent in it.
alter table waitlist
  add column if not exists locale text not null default 'en' check (locale in ('en', 'fr', 'ar'));
