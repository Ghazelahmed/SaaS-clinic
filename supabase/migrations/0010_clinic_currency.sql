-- 0010: one price unit for the whole clinic. Services follow the clinic's currency.
alter table clinics add column if not exists currency char(3) not null default 'DZD'
  check (currency ~ '^[A-Z]{3}$');
-- Existing clinics take the currency their services already use (the first one found).
update clinics c set currency = s.currency from (
  select distinct on (clinic_id) clinic_id, currency from services order by clinic_id, currency
) s where s.clinic_id = c.id;
update services sv set currency = c.currency from clinics c where sv.clinic_id = c.id;
