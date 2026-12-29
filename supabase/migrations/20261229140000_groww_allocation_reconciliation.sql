begin;

-- An authenticated fund allocation may be attached to cash evidence. Only
-- a user-confirmed amount, account, posting date and bank reference can add cash.
create function public.gmail_settle_groww_allocation(
 p_user uuid, p_message text, p_existing text default null,
 p_account text default null, p_posted date default null, p_amount bigint default null,
 p_reference text default null, p_investment text default null
) returns jsonb language plpgsql set search_path='' as $$
declare
 verified constant text := 'Units allocated. Match the actual bank debit before recording an investment. Allocated value may differ from the cash debited; the email date is not proof of the bank posting date.';
 linked constant text := 'Groww allocation linked to a verified bank debit.';
 m public.gmail_messages;
 t public.transactions;
 order_id text;
 net bigint;
 ref text;
 target text;
 other_orders bigint;
 result jsonb;
 created boolean := false;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 select * into m from public.gmail_messages where user_id=p_user and message_id=p_message for update;
 order_id := m.candidate->>'orderId';
 if not found or m.candidate->>'kind' is distinct from 'investment-allocation'
  or m.candidate->>'provider' is distinct from 'Groww'
  or coalesce(order_id,'') !~ '^[A-Z0-9]{8,64}$'
  or coalesce(m.candidate->>'netAmount','') !~ '^[1-9][0-9]{0,14}$'
  or coalesce(trim(m.candidate->>'scheme'),'')='' then
  return jsonb_build_object('status','review','reason','This Groww order could not be verified.');
 end if;
 if m.status='logged' and m.reason=linked and exists(
  select 1 from public.transactions x where x.user_id=p_user and x.id=m.transaction_id and x.type='INVESTMENT'
 ) then return jsonb_build_object('status','matched','transactionId',m.transaction_id); end if;
 if m.status<>'review' or m.reason is distinct from verified or m.transaction_id is not null then
  return jsonb_build_object('status','review','reason','Refresh this order before linking it.');
 end if;
 if exists(select 1 from public.gmail_messages g where g.user_id=p_user
  and g.candidate->>'provider'='Groww' and g.candidate->>'orderId'=order_id
  and g.status='logged' and g.reason=linked) then
  return jsonb_build_object('status','review','reason','A copy of this Groww order was already recorded. Refresh the order.');
 end if;
 net := (m.candidate->>'netAmount')::bigint;

 begin
  if p_existing is not null then
   target := p_existing;
  else
   ref := public.normalized_bank_reference(p_reference);
   if p_amount is null or p_amount<net or p_posted is null or p_posted>(now() at time zone 'Asia/Kolkata')::date
    or ref is null or ref=order_id
    or not exists(select 1 from public.accounts where user_id=p_user and id=p_account and type='BANK' and is_active)
    or not exists(select 1 from public.investments where user_id=p_user and id=p_investment and kind='MUTUAL_FUND' and is_active)
   then return jsonb_build_object('status','review','reason','Use the actual debit amount, date and bank reference from your statement. Choose its bank account and holding.'); end if;
   result := public.import_financial_event(p_user,'gmail',p_message,p_account,'debit',p_posted,ref,
    jsonb_build_object('id','gmail_'||replace(p_user::text,'-','')||'_'||p_message,'type','INVESTMENT',
     'amount',p_amount,'description',m.candidate->>'scheme','merchant','Groww','date',p_posted,
     'account_id',p_account,'investment_id',p_investment,'source','imported','is_refund',false,
     'notes','Bank debit verified by user; reference '||ref||'; Groww order '||order_id));
   if result->>'status' not in ('matched','created') then
    return jsonb_build_object('status','review','reason',result->>'reason');
   end if;
   target := result->>'transactionId';
   created := result->>'status'='created';
  end if;

  select * into t from public.transactions where user_id=p_user and id=target for update;
  if not found or t.type<>'INVESTMENT' or coalesce(t.is_refund,false) or t.reverses_transaction_id is not null
   or t.date::date>(now() at time zone 'Asia/Kolkata')::date
   or not exists(select 1 from public.accounts where user_id=p_user and id=t.account_id and type='BANK')
   or (t.investment_id is not null and not exists(
    select 1 from public.investments where user_id=p_user and id=t.investment_id and kind='MUTUAL_FUND'
   )) then raise sqlstate 'WM001'; end if;
  select coalesce(sum(orders.net),0) into other_orders from (
   select distinct on (g.candidate->>'orderId') (g.candidate->>'netAmount')::bigint as net
   from public.gmail_messages g where g.user_id=p_user and g.transaction_id=t.id
    and g.status='logged' and g.reason=linked and g.candidate->>'provider'='Groww'
   order by g.candidate->>'orderId',g.message_id
  ) orders;
  if other_orders+net>t.amount then raise sqlstate 'WM002'; end if;
 exception
  when sqlstate 'WM001' then return jsonb_build_object('status','review','reason','Choose the matching mutual fund debit. If the payment was saved as an expense, correct it to Invested first.');
  when sqlstate 'WM002' then return jsonb_build_object('status','review','reason','This bank debit does not cover the selected order and the allocations already linked to it.');
 end;

 update public.gmail_messages g set status='logged',transaction_id=t.id,reason=linked
  where g.user_id=p_user and g.status='review' and g.reason=verified and g.transaction_id is null
   and g.candidate=m.candidate;
 return jsonb_build_object('status',case when created then 'logged' else 'matched' end,'transactionId',t.id);
end;
$$;
revoke all on function public.gmail_settle_groww_allocation(uuid,text,text,text,date,bigint,text,text) from public,anon,authenticated;
grant execute on function public.gmail_settle_groww_allocation(uuid,text,text,text,date,bigint,text,text) to service_role;
notify pgrst,'reload schema';
commit;
