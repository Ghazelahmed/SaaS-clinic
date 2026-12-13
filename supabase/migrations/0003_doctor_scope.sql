-- 0003: link a doctor's login to their doctor record, so they only act on their own patients.
-- Apply after 0002_auth_tracking_security.sql.
alter table staff_members
  add column if not exists doctor_id uuid references doctors(id) on delete set null;

-- A doctor login must point at a doctor record. Otherwise it would have no scope to enforce.
alter table staff_members
  drop constraint if exists staff_doctor_needs_doctor_id;
alter table staff_members
  add constraint staff_doctor_needs_doctor_id check (role <> 'doctor' or doctor_id is not null);
