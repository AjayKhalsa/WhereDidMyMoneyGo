-- A user preference. The account is resolved from the user's active banks on use.
alter table public.profiles add column mutual_fund_account_id text;
-- Statement debits can verify a set of orders without identifying each pair.
alter table public.gmail_messages add column investment_funding_ids text[];
notify pgrst,'reload schema';
