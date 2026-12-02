-- Add employee provident fund as a holding type. No records, balances or RPCs change.
-- Keep the old guard until its replacement has validated all existing rows.
alter table public.investments add constraint investments_kind_with_epf_check
  check (kind in ('EPF','PPF','MUTUAL_FUND','FD','STOCKS','NPS','GOLD','OTHER')) not valid;
alter table public.investments validate constraint investments_kind_with_epf_check;
alter table public.investments drop constraint investments_kind_check;
alter table public.investments rename constraint investments_kind_with_epf_check to investments_kind_check;
