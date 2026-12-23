begin;

-- Import and resolve the review receipt in the same transaction. This function
-- is called only by the authenticated sync worker or the signed-in review API.
create function public.gmail_commit_investment(
 p_user uuid, p_message text, p_account text, p_investment text default null,
 p_automatic boolean default false, p_existing text default null, p_separate boolean default false
) returns text language plpgsql set search_path='' as $$
declare
 m public.gmail_messages;
 a jsonb;
 posting_day date;
 holding text;
 options text[];
 reference text;
 event_time text;
 time_note text;
 mutual_fund boolean;
 tx jsonb;
 result jsonb;
 matched text;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 select * into m from public.gmail_messages where user_id=p_user and message_id=p_message for update;
 if not found then raise exception 'Message not found';end if;
 if m.status<>'review' then return m.status;end if;
 a:=m.candidate;
 if a->>'direction' is distinct from 'debit' or coalesce(a->>'instrument','') not in ('bank','debit_card')
   or coalesce(a->>'merchant','') !~* '\m(groww|zerodha|mutual funds?|bse star mf|mf utilities india|nse nmf( ii)?)\M'
   or a->>'refundStatus' is not null or coalesce(a->>'date','') !~ '^\d{4}-\d{2}-\d{2}$'
   or coalesce((a->>'amount')::bigint,0)<=0 then return 'review';end if;
 posting_day:=(a->>'date')::date;
 if posting_day>(now() at time zone 'Asia/Kolkata')::date or
   (a->>'accountId' is not null and a->>'accountId'<>p_account) or
   not exists(select 1 from public.accounts where user_id=p_user and id=p_account and type='BANK' and is_active)
   then return 'review';end if;

 mutual_fund:=upper(regexp_replace(trim(a->>'merchant'),'[[:space:]]+',' ','g'))
   in ('MUTUAL FUNDS ICCL','MUTUAL FUND ICCL','GROWW MUTUAL FUNDS','GROWW MUTUAL FUND',
       'BSE STAR MF','MF UTILITIES INDIA','NSE NMF','NSE NMF II');
 reference:=public.normalized_bank_reference(a->>'reference');
 if p_automatic then
  if a->>'accountId' is distinct from p_account then return 'review';end if;
  begin
   matched:=public.gmail_match_recorded(p_user,p_message,true);
   if matched='matched' and not exists(
     select 1 from public.gmail_messages g join public.transactions t on t.user_id=g.user_id and t.id=g.transaction_id
     where g.user_id=p_user and g.message_id=p_message and t.type='INVESTMENT' and t.account_id=p_account
   ) then raise sqlstate 'WM001';end if;
  exception when sqlstate 'WM001' then
   update public.gmail_messages set reason='A saved transaction matches this debit. Correct it to Invested in Transactions, then link it here.'
   where user_id=p_user and message_id=p_message;
   return 'review';
  end;
  if matched in ('matched','duplicate') then return matched;end if;
  -- Earlier review decisions are resolved individually. Parser retries can
  -- recover interrupted first attempts, without making older review items post.
  if m.parser_version<>0 or not mutual_fund or a->>'instrument'<>'bank' or reference is null
    or a->>'accountId' is distinct from p_account or p_existing is not null or p_separate
    or not exists(select 1 from public.gmail_connections where user_id=p_user and start_date<=posting_day)
    then return 'review';end if;
  select array_agg(id) into options from public.investments where user_id=p_user and kind='MUTUAL_FUND' and is_active;
  if coalesce(cardinality(options),0)<>1 then
   update public.gmail_messages set reason='Choose the mutual fund holding for this bank debit.' where user_id=p_user and message_id=p_message;
   return 'review';
  end if;
  holding:=options[1];
 elsif p_existing is not null then
  if not exists(select 1 from public.transactions where user_id=p_user and id=p_existing and type='INVESTMENT' and account_id=p_account
    and amount=(a->>'amount')::bigint and abs(date::date-posting_day)<=3) then return 'review';end if;
 else
  select id into holding from public.investments where user_id=p_user and id=p_investment and is_active
   and (not mutual_fund or kind='MUTUAL_FUND');
  if not found then return 'review';end if;
 end if;

 event_time:=a->>'date';
 time_note:='; transaction time unknown';
 if a->>'timeSource' in ('bank','payment') and a->>'timeConfidence'='exact' and
    a->>'occurredAt' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$' and left(a->>'occurredAt',10)=event_time then
  event_time:=a->>'occurredAt';
  time_note:='; transaction time '||event_time||' Asia/Kolkata; source '||(a->>'timeSource');
 elsif a->>'timeSource'='gmail' and a->>'occurredAt' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$' then
  time_note:=time_note||'; email received '||(a->>'occurredAt')||' Asia/Kolkata (fallback only; bank date retained)';
 end if;
 tx:=jsonb_build_object('id','gmail_'||replace(p_user::text,'-','')||'_'||p_message,
  'type','INVESTMENT','amount',a->'amount','description',a->>'merchant','merchant',a->>'merchant',
  'date',event_time,'account_id',p_account,'investment_id',holding,'source','imported','is_refund',false,
  'notes','Gmail bank alert; message '||p_message||coalesce('; reference '||reference,'')||time_note);
 begin
  result:=public.import_financial_event(p_user,'gmail',p_message,p_account,'debit',posting_day,reference,tx,'[]',
     null,p_existing,not p_automatic and p_existing is null and p_separate);
  if result->>'status' in ('matched','created') and not exists(
    select 1 from public.transactions where user_id=p_user and id=result->>'transactionId'
      and type='INVESTMENT' and account_id=p_account
  ) then raise sqlstate 'WM001';end if;
 exception when sqlstate 'WM001' then
  -- Undo any provisional source links for an existing expense or transfer.
  result:=jsonb_build_object('status','review','reason','A saved transaction matches this debit but is not marked Invested. Correct its type in Transactions, then link it here.');
 end;
 if result->>'status'='review' then
  update public.gmail_messages set reason=result->>'reason' where user_id=p_user and message_id=p_message;
  return 'review';
 elsif result->>'status'='removed' then
  update public.gmail_messages set status='duplicate',reason=result->>'reason' where user_id=p_user and message_id=p_message;
  return 'duplicate';
 end if;
 update public.gmail_messages set status='logged',transaction_id=result->>'transactionId',
  category_review=false,category_review_snapshot=null,reason=case when result->>'status'='matched' then result->>'reason' end
  where user_id=p_user and message_id=p_message;
 return case when result->>'status'='created' then 'logged' else 'matched' end;
end $$;
revoke all on function public.gmail_commit_investment(uuid,text,text,text,boolean,text,boolean) from public,anon,authenticated;
grant execute on function public.gmail_commit_investment(uuid,text,text,text,boolean,text,boolean) to service_role;
notify pgrst,'reload schema';
commit;
