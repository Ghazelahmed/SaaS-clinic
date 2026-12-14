-- 0009: the patient's answer to the visit-day WhatsApp reminder.
alter table appointments add column if not exists patient_confirmed_at timestamptz;
alter table appointments add column if not exists modify_requested_at timestamptz;
