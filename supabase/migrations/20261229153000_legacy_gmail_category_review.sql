begin;

-- Nullable columns added since a receipt was saved do not amount to a ledger edit.
create or replace function public.gmail_review_save(p_user uuid,p_message text,p_type text,p_account text,
 p_destination text,p_category text,p_refund boolean,p_allow_duplicate boolean default false,p_rule jsonb default null)
returns text language plpgsql set search_path='' as $$
declare m public.gmail_messages;t public.transactions;result text;before_rule jsonb;after_rule jsonb;current_rule jsonb;r public.rules;c jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 select * into m from public.gmail_messages where user_id=p_user and message_id=p_message for update;
 if not found then raise exception 'Message not found';end if;
 if m.category_review and m.status='logged' then
  select * into t from public.transactions where id=m.transaction_id and user_id=p_user for update;
  if not found or jsonb_strip_nulls(to_jsonb(t)) is distinct from jsonb_strip_nulls(m.category_review_snapshot) then raise exception 'The saved entry changed; keep the current entry or review it in the ledger';end if;
  if t.type<>'EXPENSE' and not (t.type='INCOME' and coalesce(t.is_refund,false)) then
   raise exception 'This entry no longer has an expense or refund category';
  end if;
  if t.category_id='adjustment' or p_category='adjustment' or
     not exists(select 1 from public.categories where id=p_category and user_id=p_user) then
   raise exception 'Choose a spending category';
  end if;
  update public.transactions set category_id=p_category,updated_at=now() where id=t.id and user_id=p_user;
  update public.gmail_messages set category_review=false,category_review_snapshot=null,reason=null where user_id=p_user and message_id=p_message;
  result:='categorized';
 elsif m.status='review' then
  result:=public.gmail_commit(p_user,p_message,p_type,p_account,p_destination,p_category,p_refund,true,p_allow_duplicate);
 else return m.status;end if;
 if result not in ('logged','categorized') or p_type<>'EXPENSE' or p_refund or p_rule is null then return result;end if;
 after_rule:=(p_rule->'after')||jsonb_build_object('user_id',p_user);
 select * into r from jsonb_populate_record(null::public.rules,after_rule);
 if r.category_id<>p_category or r.learning_evidence->>'source'<>'gmail-correction' or nullif(r.learning_evidence->>'merchantKey','') is null then raise exception 'Invalid learned correction';end if;
 select to_jsonb(x) into current_rule from public.rules x where id=r.id for update;
 if current_rule is not null and current_rule->>'user_id'<>p_user::text then raise exception 'Rule is not owned';end if;
 if p_rule->'before'<>'null'::jsonb then select to_jsonb(jsonb_populate_record(null::public.rules,(p_rule->'before')||jsonb_build_object('user_id',p_user))) into before_rule;end if;
 if public.finance_row_image(current_rule) is distinct from public.finance_row_image(before_rule) then raise exception 'Saved rule changed; reload before learning this correction';end if;
 insert into public.rules select r.* on conflict(id) do update set category_id=excluded.category_id,confidence=excluded.confidence,times_applied=excluded.times_applied,updated_at=excluded.updated_at,learning_evidence=excluded.learning_evidence;
 -- Preserve contexts on existing rules; new correction rules start without inferred personal tags.
 return result;
end $$;

notify pgrst,'reload schema';
commit;
