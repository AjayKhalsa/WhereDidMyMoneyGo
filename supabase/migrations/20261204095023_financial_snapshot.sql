-- Return a complete, consistent ledger snapshot in one authenticated request.
create function public.financial_snapshot() returns jsonb
language sql stable security invoker set search_path = '' as $$
  with owner_id as (select auth.uid() as id)
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from public.profiles p where p.id = owner_id.id),
    'accounts', coalesce((select jsonb_agg(to_jsonb(r) order by r.id)
      from public.accounts r where r.user_id = owner_id.id), '[]'::jsonb),
    'credit_cards', coalesce((select jsonb_agg(to_jsonb(r) order by r.id)
      from public.credit_cards r where r.user_id = owner_id.id), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(to_jsonb(r) order by r.id)
      from public.categories r where r.user_id = owner_id.id), '[]'::jsonb),
    'transactions', coalesce((select jsonb_agg(to_jsonb(r) order by r.id)
      from public.transactions r where r.user_id = owner_id.id), '[]'::jsonb),
    'transaction_contexts', coalesce((select jsonb_agg(to_jsonb(r) order by r.transaction_id, r.type, r.value)
      from public.transaction_contexts r where r.user_id = owner_id.id), '[]'::jsonb),
    'recurring', coalesce((select jsonb_agg(to_jsonb(r) order by r.id)
      from public.recurring r where r.user_id = owner_id.id), '[]'::jsonb),
    'goals', coalesce((select jsonb_agg(to_jsonb(r) order by r.id)
      from public.goals r where r.user_id = owner_id.id), '[]'::jsonb),
    'investments', coalesce((select jsonb_agg(to_jsonb(r) order by r.id)
      from public.investments r where r.user_id = owner_id.id), '[]'::jsonb),
    'income_sources', coalesce((select jsonb_agg(to_jsonb(r) order by r.id)
      from public.income_sources r where r.user_id = owner_id.id), '[]'::jsonb),
    'rules', coalesce((select jsonb_agg(to_jsonb(r) order by r.id)
      from public.rules r where r.user_id = owner_id.id), '[]'::jsonb),
    'rule_contexts', coalesce((select jsonb_agg(to_jsonb(r) order by r.rule_id, r.type, r.value)
      from public.rule_contexts r where r.user_id = owner_id.id), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(to_jsonb(r) order by r.id)
      from public.people r where r.user_id = owner_id.id), '[]'::jsonb),
    'splits', coalesce((select jsonb_agg(to_jsonb(r) order by r.id)
      from public.splits r where r.user_id = owner_id.id), '[]'::jsonb),
    'money_links', coalesce((select jsonb_agg(to_jsonb(r) order by r.id)
      from public.money_links r where r.user_id = owner_id.id), '[]'::jsonb)
  ) from owner_id where owner_id.id is not null;
$$;
revoke all on function public.financial_snapshot() from public, anon, service_role;
grant execute on function public.financial_snapshot() to authenticated;
