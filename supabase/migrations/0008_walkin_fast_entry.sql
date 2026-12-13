-- 0008: walk-in patients without a phone number, with ID number and age.
alter table queue_tickets alter column patient_phone drop not null;
alter table queue_tickets add column if not exists patient_id_number text
  check (patient_id_number is null or patient_id_number ~ '^[A-Z0-9-]{4,20}$');
alter table queue_tickets add column if not exists patient_age int
  check (patient_age is null or patient_age between 0 and 120);
