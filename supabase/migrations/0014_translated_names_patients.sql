-- Optional French and Arabic names for departments and services.
-- The base name stays as typed (English). A missing translation falls back to the base name.
alter table departments add column if not exists name_fr text check (name_fr is null or length(name_fr) <= 60);
alter table departments add column if not exists name_ar text check (name_ar is null or length(name_ar) <= 60);
alter table services add column if not exists name_fr text check (name_fr is null or length(name_fr) <= 120);
alter table services add column if not exists name_ar text check (name_ar is null or length(name_ar) <= 120);
