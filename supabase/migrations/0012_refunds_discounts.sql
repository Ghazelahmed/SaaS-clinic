-- 0012: refunds are negative payment rows (nothing is deleted), visits can carry a discount.
-- Run after 0011. Safe to run once.

alter table payments drop constraint if exists payments_amount_cents_check;
alter table payments add constraint payments_amount_nonzero check (amount_cents <> 0);

alter table appointments add column if not exists discount_cents int not null default 0
  check (discount_cents >= 0 and discount_cents <= 10000000000);
