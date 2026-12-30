-- Keeps test money apart from real money. Apply after merchant-paid-proof.sql.
-- Every receipt, driver earning and ledger journal says whether it is test money. The database
-- decides from the payment's own proof, never the caller, and it never changes afterwards.
-- Miles, hours, expenses and HOC costs have no payment, so the person saving them says real or
-- test. Entries from before this file say neither, and stay "unclassified". They are never guessed.
-- Totals, settlements and exports read one side only. Nothing is deleted. Old payment rows are
-- classified below, and the whole file is undone if any old row would change.
begin;
lock table mt_private.hoc_payment_receipts,mt_private.driver_earnings,mt_private.hoc_pay_journals,mt_private.hoc_pay_entries,mt_private.driver_mileage,mt_private.driver_gps_runs,mt_private.driver_expenses,mt_private.driver_hours,mt_private.hoc_network_costs in share row exclusive mode;
-- A fingerprint of every old row, without the new columns. Compared again at the end.
create function pg_temp.hoc_rows() returns jsonb language plpgsql as $$
declare t text;h text;n bigint;o jsonb:='{}';
begin
 foreach t in array array['hoc_payment_receipts','driver_earnings','hoc_pay_journals','hoc_pay_entries','driver_mileage','driver_gps_runs','driver_expenses','driver_hours','hoc_network_costs'] loop
  execute format('select count(*),md5(coalesce(string_agg(r,'''' order by r),'''')) from (select (to_jsonb(x)-''test''-''mode''-case when %L=''driver_hours'' then ''voided_at'' else '''' end)::text r from mt_private.%I x) y',t,t) into n,h;
  o:=o||jsonb_build_object(t,jsonb_build_array(n,h));
 end loop;
 return o;
end;$$;
create temporary table hoc_before on commit drop as select pg_temp.hoc_rows() rows;
alter table mt_private.hoc_payment_receipts add column test boolean;
alter table mt_private.driver_earnings add column test boolean;
alter table mt_private.hoc_pay_journals add column test boolean;

-- An order that ever took a test payment. The scorecard already used this rule.
create function mt_private.hoc_order_took_test(p_order uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from mt_private.hoc_pay_attempts where order_id=p_order and mode='sandbox' and charge_ref is not null)
  or exists(select 1 from mt_private.hoc_merchant_proofs where order_id=p_order and test);
$$;
update mt_private.hoc_payment_receipts set test=mt_private.hoc_order_took_test(order_id);
-- Deliveries from before receipts existed were paid at the restaurant, so they are real.
update mt_private.driver_earnings e set test=coalesce((select r.test from mt_private.hoc_payment_receipts r where r.order_id=e.order_id),mt_private.hoc_order_took_test(e.order_id));
-- Journals are permanent. Only this new, empty column is filled in, once, inside this transaction.
alter table mt_private.hoc_pay_journals disable trigger hoc_pay_journals_permanent;
update mt_private.hoc_pay_journals j set test=(select a.mode='sandbox' from mt_private.hoc_pay_attempts a where a.id=split_part(j.source_key,':',2)::uuid) where j.kind in ('fee_collected','fee_refund');
update mt_private.hoc_pay_journals j set test=coalesce((select e.test from mt_private.driver_earnings e where e.order_id=j.order_id),(select r.test from mt_private.hoc_payment_receipts r where r.order_id=j.order_id),nullif(mt_private.hoc_order_took_test(j.order_id),false)) where j.kind in ('delivered_automatic','delivered_weekly');
-- A settlement has no order. It is clear only when the merchant's balances are all test or all real.
do $$
declare m record;
begin
 for m in select s.merchant_id,bool_or(d.test) has_test,bool_or(not d.test) has_real from (select distinct merchant_id from mt_private.hoc_pay_journals where kind='weekly_settlement') s
   left join mt_private.hoc_pay_journals d on d.merchant_id=s.merchant_id and d.kind='delivered_weekly' group by 1 loop
  if m.has_test is not distinct from m.has_real then raise exception 'Settlements for % cover both test and real orders. Classify them by hand first. Nothing was changed.',m.merchant_id;end if;
  update mt_private.hoc_pay_journals set test=m.has_test where merchant_id=m.merchant_id and kind='weekly_settlement';
 end loop;
end;$$;
do $$
declare k text;
begin
 select string_agg(source_key,', ' order by source_key) into k from (select source_key from mt_private.hoc_pay_journals where test is null order by 1 limit 10) x;
 if k is not null then raise exception 'No proof says whether these are test or real: %. Classify them by hand first. Nothing was changed.',k;end if;
end;$$;
alter table mt_private.hoc_pay_journals enable trigger hoc_pay_journals_permanent;
alter table mt_private.hoc_payment_receipts alter column test set not null;
alter table mt_private.driver_earnings alter column test set not null;
alter table mt_private.hoc_pay_journals alter column test set not null;
create index hoc_journals_class on mt_private.hoc_pay_journals(merchant_id,test);

create function mt_private.hoc_money_class() returns trigger language plpgsql security definer set search_path='' as $$
declare v boolean;
begin
 if tg_op='UPDATE' then
  if new.test is distinct from old.test or new.order_id is distinct from old.order_id then raise exception 'Test and real money are never reclassified' using errcode='42501';end if;
  return new;
 end if;
 if tg_table_name='hoc_payment_receipts' then
  v:=mt_private.hoc_order_took_test(new.order_id);
  -- Staff cannot call an order really paid after it took a test payment. Start a new order instead.
  if v and not exists(select 1 from mt_private.hoc_merchant_proofs p where p.order_id=new.order_id and new.provider='shopify' and p.provider_order_hash=new.reference_hash)
   and not exists(select 1 from mt_private.hoc_pay_attempts a where a.order_id=new.order_id and a.state='succeeded' and new.provider='stripe' and encode(sha256(convert_to(lower(a.intent_ref),'UTF8')),'hex')=new.reference_hash) then
   raise exception 'This order took a test payment. Make a new order for real money.' using errcode='42501';end if;
 elsif tg_table_name='driver_earnings' then
  select r.test into v from mt_private.hoc_payment_receipts r where r.order_id=new.order_id;
  if v is null then raise exception 'Driver earnings need a payment receipt' using errcode='42501';end if;
 elsif new.kind in ('fee_collected','fee_refund') then
  select a.mode='sandbox' into v from mt_private.hoc_pay_attempts a where a.id=split_part(new.source_key,':',2)::uuid and a.order_id=new.order_id;
 elsif new.kind in ('delivered_automatic','delivered_weekly') then
  select e.test into v from mt_private.driver_earnings e where e.order_id=new.order_id;
 else v:=new.test;end if;
 if v is null or (new.test is not null and new.test<>v) then raise exception 'Test or real money must be clear' using errcode='42501';end if;
 new.test:=v;
 return new;
end;$$;
create trigger hoc_money_class before insert or update on mt_private.hoc_payment_receipts for each row execute function mt_private.hoc_money_class();
create trigger hoc_money_class before insert or update on mt_private.driver_earnings for each row execute function mt_private.hoc_money_class();
create trigger hoc_money_class before insert on mt_private.hoc_pay_journals for each row execute function mt_private.hoc_money_class();
revoke all on function mt_private.hoc_order_took_test(uuid),mt_private.hoc_money_class() from public,anon,authenticated,service_role;

-- From hoc-pay.sql. Only a settlement states its side; every other journal is worked out above.
drop function mt_private.hoc_pay_post(text,text,uuid,text,jsonb);
create or replace function mt_private.hoc_pay_post(p_key text,p_merchant text,p_order uuid,p_kind text,p_lines jsonb,p_test boolean default null) returns boolean language plpgsql security definer set search_path='' as $$
declare j uuid;
begin
 if (select coalesce(sum(value::integer),1) from jsonb_each_text(p_lines))<>0 then raise exception 'Ledger entry does not balance';end if;
 insert into mt_private.hoc_pay_journals(source_key,merchant_id,order_id,kind,test) values(p_key,p_merchant,p_order,p_kind,p_test) on conflict(source_key) do nothing returning id into j;
 if j is null then return false;end if;
 insert into mt_private.hoc_pay_entries(journal_id,account,cents) select j,key,value::integer from jsonb_each_text(p_lines) where value::integer<>0;
 return true;
end;$$;
revoke all on function mt_private.hoc_pay_post(text,text,uuid,text,jsonb,boolean) from public,anon,authenticated,service_role;

-- From merchant-paid-proof.sql. Real unless test is asked for. Each side pays off its own balance.
drop function public.hoc_pay_settle(text,integer,text);drop function mt_private.hoc_pay_settle(text,integer,text);
drop function public.hoc_pay_balances();drop function mt_private.hoc_pay_balances();
create function mt_private.hoc_pay_settle(p_merchant text,p_cents integer,p_reference text,p_test boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare due integer;k text:=case when p_test then 'settle-test:' else 'settle:' end||p_merchant||':'||p_reference;prior integer;
begin
 if p_test is null then raise exception 'Invalid settlement';end if;
 if not mt_private.hoc_is_network_operator() then raise exception 'Settlement unavailable' using errcode='42501';end if;
 if not exists(select 1 from mt_private.hoc_merchant_proofs where merchant_id=p_merchant and test=p_test) then perform mt_private.hoc_pay_require_on();end if;
 if p_cents is null or p_cents<=0 or p_reference is null or p_reference !~ '^[A-Za-z0-9][A-Za-z0-9 ._:#-]{0,79}$' then raise exception 'Invalid settlement';end if;
 perform pg_advisory_xact_lock(hashtext('hoc-settle:'||p_merchant));
 -- Test settlements from before this file used the plain key.
 select e.cents into prior from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id and e.account='settlement_cash' where j.test=p_test and j.source_key in (k,'settle:'||p_merchant||':'||p_reference);
 select coalesce(sum(e.cents),0) into due from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where j.merchant_id=p_merchant and j.test=p_test and e.account='merchant_receivable';
 if prior is not null then
  if prior<>p_cents then raise exception 'Settlement reference already used';end if;
 else
  if p_cents>due then raise exception 'Settlement is more than the balance due';end if;
  if not mt_private.hoc_pay_post(k,p_merchant,null,'weekly_settlement',jsonb_build_object('settlement_cash',p_cents,'merchant_receivable',-p_cents),p_test) then raise exception 'Settlement reference already used';end if;
  due:=due-p_cents;
 end if;
 return jsonb_build_object('merchant',p_merchant,'due_cents',due,'test',p_test);
end;$$;
create function mt_private.hoc_pay_balances(p_test boolean default false) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if p_test is null then raise exception 'Choose test or real balances';end if;
 if not mt_private.hoc_is_network_operator() then raise exception 'Balances unavailable' using errcode='42501';end if;
 if not exists(select 1 from mt_private.hoc_merchant_proofs) then perform mt_private.hoc_pay_require_on();end if;
 return coalesce((select jsonb_object_agg(merchant_id,accounts) from (select merchant_id,jsonb_object_agg(account,cents) accounts from
  (select j.merchant_id,e.account,sum(e.cents) cents from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where j.test=p_test and (mt_private.hoc_pay_on() or exists(select 1 from mt_private.hoc_merchant_proofs p where p.merchant_id=j.merchant_id)) group by 1,2) x group by 1) y),'{}'::jsonb);
end;$$;
create function public.hoc_pay_settle(p_merchant text,p_cents integer,p_reference text,p_test boolean default false) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_settle(p_merchant,p_cents,p_reference,p_test)$$;
create function public.hoc_pay_balances(p_test boolean default false) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_balances(p_test)$$;
revoke all on function public.hoc_pay_settle(text,integer,text,boolean),mt_private.hoc_pay_settle(text,integer,text,boolean),public.hoc_pay_balances(boolean),mt_private.hoc_pay_balances(boolean) from public,anon,authenticated,service_role;
grant execute on function public.hoc_pay_settle(text,integer,text,boolean),mt_private.hoc_pay_settle(text,integer,text,boolean),public.hoc_pay_balances(boolean),mt_private.hoc_pay_balances(boolean) to authenticated;

-- Work logs and HOC costs. Null means an older app that did not ask, so it stays unclassified.
create function mt_private.hoc_mode(p_mode text) returns text language plpgsql immutable set search_path='' as $$
begin
 if p_mode is null then return 'unclassified';end if;
 if p_mode not in ('real','test') then raise exception 'Choose real or test';end if;
 return p_mode;
end;$$;
create function mt_private.hoc_mode_fixed() returns trigger language plpgsql set search_path='' as $$
begin
 if new.mode is distinct from old.mode then raise exception 'Real or test is never changed. Remove the entry and save it again.' using errcode='42501';end if;return new;
end;$$;
do $$
declare t text;
begin
 foreach t in array array['driver_mileage','driver_gps_runs','driver_expenses','driver_hours','hoc_network_costs'] loop
  execute format('alter table mt_private.%I add column mode text not null default ''unclassified'' check(mode in (''real'',''test'',''unclassified''))',t);
  execute format('create trigger hoc_mode_fixed before update on mt_private.%I for each row execute function mt_private.hoc_mode_fixed()',t);
 end loop;
end;$$;
-- One total per day for real work and one for test work. The two never replace each other.
alter table mt_private.driver_hours drop constraint driver_hours_pkey;
alter table mt_private.driver_hours add primary key(driver_id,day,mode);
alter table mt_private.driver_hours add column voided_at timestamptz;

drop function public.mt_driver_log_mileage(uuid,date,integer,integer);drop function mt_private.mt_driver_log_mileage(uuid,date,integer,integer);
drop function public.mt_driver_gps_log(uuid,date,integer);drop function mt_private.mt_driver_gps_log(uuid,date,integer);
drop function public.mt_driver_add_expense(uuid,date,text,integer);drop function mt_private.mt_driver_add_expense(uuid,date,text,integer);
drop function public.mt_driver_set_minutes(date,integer);drop function mt_private.mt_driver_set_minutes(date,integer);
drop function public.hoc_network_add_cost(uuid,text,date,text,integer);drop function mt_private.hoc_network_add_cost(uuid,text,date,text,integer);
create function mt_private.mt_driver_log_mileage(p_id uuid,p_day date,p_start integer,p_end integer,p_mode text default null) returns boolean language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date; existing mt_private.driver_mileage;
 m text:=mt_private.hoc_mode(p_mode);
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_id is null or p_day is null or p_day>today or p_day<today-90 or p_start is null or p_end is null or p_start<0 or p_end<=p_start or p_end::bigint-p_start>5000 then raise exception 'Enter valid odometer readings and date';end if;
 perform pg_advisory_xact_lock(hashtext(auth.uid()::text||':mileage'));
 select * into existing from mt_private.driver_mileage where id=p_id;
 if found then
  if existing.driver_id=auth.uid() and existing.day=p_day and existing.start_tenths=p_start and existing.end_tenths=p_end and existing.mode=m and existing.voided_at is null then return true;end if;
  raise exception 'Mileage entry conflict';
 end if;
 if exists(select 1 from mt_private.driver_mileage where driver_id=auth.uid() and voided_at is null and start_tenths<p_end and end_tenths>p_start) then raise exception 'Odometer readings overlap another entry';end if;
 insert into mt_private.driver_mileage(id,driver_id,day,start_tenths,end_tenths,mode) values(p_id,auth.uid(),p_day,p_start,p_end,m);
 return true;
end;$$;
create function public.mt_driver_log_mileage(p_id uuid,p_day date,p_start integer,p_end integer,p_mode text default null) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_log_mileage(p_id,p_day,p_start,p_end,p_mode); $$;
create function mt_private.mt_driver_gps_log(p_id uuid,p_day date,p_miles integer,p_mode text default null) returns boolean language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
 m text:=mt_private.hoc_mode(p_mode);
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_id is null or p_day is null or p_day>today or p_day<today-90 or p_miles is null or p_miles not between 1 and 5000 then raise exception 'Invalid GPS mileage';end if;
 perform pg_advisory_xact_lock(hashtext(auth.uid()::text||':mileage'));
 if exists(select 1 from mt_private.driver_mileage where driver_id=auth.uid() and day=p_day and voided_at is null) then raise exception 'Use only one mileage method per date';end if;
 insert into mt_private.driver_gps_runs(id,driver_id,day,miles_tenths,mode) values(p_id,auth.uid(),p_day,p_miles,m) on conflict(id) do nothing;
 if not exists(select 1 from mt_private.driver_gps_runs where id=p_id and driver_id=auth.uid() and day=p_day and miles_tenths=p_miles and mode=m and voided_at is null) then raise exception 'GPS entry conflict';end if;
 return true;
end;$$;
create function public.mt_driver_gps_log(p_id uuid,p_day date,p_miles integer,p_mode text default null) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_gps_log(p_id,p_day,p_miles,p_mode); $$;
create function mt_private.mt_driver_add_expense(p_id uuid,p_day date,p_category text,p_cents integer,p_mode text default null) returns boolean language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
 m text:=mt_private.hoc_mode(p_mode);
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_id is null or p_day is null or p_day>today or p_day<today-90 or p_category is null or p_category not in ('fuel','maintenance','insurance','parking','processing','other') or p_cents is null or p_cents not between 1 and 1000000 then raise exception 'Invalid expense';end if;
 insert into mt_private.driver_expenses(id,driver_id,day,category,cents,mode) values(p_id,auth.uid(),p_day,p_category,p_cents,m) on conflict(id) do nothing;
 if not exists(select 1 from mt_private.driver_expenses where id=p_id and driver_id=auth.uid() and day=p_day and category=p_category and cents=p_cents and mode=m and voided_at is null) then raise exception 'Expense conflict';end if;
 return true;
end;$$;
create function public.mt_driver_add_expense(p_id uuid,p_day date,p_category text,p_cents integer,p_mode text default null) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_add_expense(p_id,p_day,p_category,p_cents,p_mode); $$;
create function mt_private.mt_driver_set_minutes(p_day date,p_minutes integer,p_mode text default null) returns boolean language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
 m text:=mt_private.hoc_mode(p_mode);
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_day is null or p_day>today or p_day<today-90 or p_minutes is null or p_minutes not between 0 and 1440 then raise exception 'Invalid hours';end if;
 perform pg_advisory_xact_lock(hashtext(auth.uid()::text||':hours'));
 if p_minutes+(select coalesce(sum(minutes),0) from mt_private.driver_hours where driver_id=auth.uid() and day=p_day and mode<>m and voided_at is null)>1440 then raise exception 'A day has 24 hours';end if;
 insert into mt_private.driver_hours(driver_id,day,minutes,mode) values(auth.uid(),p_day,p_minutes,m) on conflict(driver_id,day,mode) do update set minutes=excluded.minutes,voided_at=null;return true;
end;$$;
create function public.mt_driver_set_minutes(p_day date,p_minutes integer,p_mode text default null) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_set_minutes(p_day,p_minutes,p_mode); $$;
create function mt_private.hoc_network_add_cost(p_id uuid,p_merchant text,p_day date,p_category text,p_cents integer,p_mode text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
 m text:=mt_private.hoc_mode(p_mode);
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501';end if;
 if p_id is null or p_day is null or p_day>today or p_day<today-366 or p_category is null or p_category not in ('hosting','routing','processing','insurance','marketing','other') or p_cents is null or p_cents not between 1 and 100000000 then raise exception 'Invalid network cost';end if;
 insert into mt_private.hoc_network_costs(id,merchant_id,day,category,cents,created_by,mode)
 values(p_id,p_merchant,p_day,p_category,p_cents,auth.uid(),m) on conflict(id) do nothing;
 if not exists(select 1 from mt_private.hoc_network_costs where id=p_id and created_by=auth.uid() and merchant_id is not distinct from p_merchant and day=p_day and category=p_category and cents=p_cents and mode=m and voided_at is null) then raise exception 'Cost reference conflict';end if;
 return true;
end;$$;
create function public.hoc_network_add_cost(p_id uuid,p_merchant text,p_day date,p_category text,p_cents integer,p_mode text default null) returns boolean language sql security invoker set search_path='' as $$ select mt_private.hoc_network_add_cost(p_id,p_merchant,p_day,p_category,p_cents,p_mode); $$;
-- Old hours that say neither real nor test can be set aside, then saved again the right way.
create function mt_private.mt_driver_void_minutes(p_day date) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 update mt_private.driver_hours set voided_at=now() where driver_id=auth.uid() and day=p_day and mode='unclassified' and voided_at is null;return found;
end;$$;
create function public.mt_driver_void_minutes(p_day date) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_void_minutes(p_day); $$;
-- One driver's miles, minutes and expenses on one side.
create function mt_private.hoc_driver_work(p_driver uuid,p_start date,p_end date,p_mode text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'miles_tenths',(select coalesce(sum(end_tenths-start_tenths),0) from mt_private.driver_mileage where driver_id=p_driver and day between p_start and p_end and mode=p_mode and voided_at is null)+(select coalesce(sum(miles_tenths),0) from mt_private.driver_gps_runs where driver_id=p_driver and day between p_start and p_end and mode=p_mode and voided_at is null),
 'minutes',(select coalesce(sum(minutes),0) from mt_private.driver_hours where driver_id=p_driver and day between p_start and p_end and mode=p_mode and voided_at is null),
 'expenses',coalesce((select jsonb_agg(jsonb_build_object('id',id,'day',day,'category',category,'cents',cents) order by day,created_at) from mt_private.driver_expenses where driver_id=p_driver and day between p_start and p_end and mode=p_mode and voided_at is null),'[]'::jsonb));
$$;
revoke all on function mt_private.hoc_mode(text),mt_private.hoc_mode_fixed(),mt_private.hoc_driver_work(uuid,date,date,text) from public,anon,authenticated,service_role;
do $$
declare f record;
begin
 for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','mt_private') and p.proname in ('mt_driver_log_mileage','mt_driver_gps_log','mt_driver_add_expense','mt_driver_set_minutes','mt_driver_void_minutes','hoc_network_add_cost') loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f.sig);execute format('grant execute on function %s to authenticated',f.sig);
 end loop;
end;$$;

-- The driver's offer says when an order is a test.
create or replace function mt_private.mt_driver_jobs() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'merchant_id',m.slug,'merchant_name',m.name,'pickup_address',d.pickup_address,'order_number',o.order_number,'customer_name',case when d.assigned_driver_id=auth.uid() then o.customer_name else null end,'customer_phone',case when d.assigned_driver_id=auth.uid() then o.customer_phone else null end,'pickup_time',o.pickup_time,'order_items',case when d.assigned_driver_id=auth.uid() then o.order_items else '[]'::jsonb end,'subtotal_cents',case when d.assigned_driver_id=auth.uid() then o.subtotal_cents else null end,'delivery',jsonb_build_object('address',case when d.assigned_driver_id=auth.uid() then d.address else null end,'city',case when d.assigned_driver_id=auth.uid() then d.city else null end,'state',case when d.assigned_driver_id=auth.uid() then d.state else null end,'zip',case when d.assigned_driver_id=auth.uid() then d.zip else null end,'notes',case when d.assigned_driver_id=auth.uid() then d.notes else null end,'distance_meters',d.distance_meters,'driver_fee_cents',d.driver_fee_cents,'tip_cents',mt_private.hoc_driver_tip_left(d.order_id),'test',coalesce((select r.test from mt_private.hoc_payment_receipts r where r.order_id=d.order_id),false),'status',d.status,'attempt',d.attempt,'driver_accepted',coalesce(d.assigned_driver_id=auth.uid() and d.driver_accepted_attempt=d.attempt,false))) order by o.pickup_time) from public.mi_tierra_deliveries d join public.mi_tierra_orders o on o.id=d.order_id join mt_private.hoc_merchants m on m.slug=o.merchant_id where d.attempt>0 and ((d.assigned_driver_id=auth.uid() and d.status in ('assigned','picked_up','failed')) or (d.assigned_driver_id is null and d.status='assigned' and mt_private.hoc_my_driver_available()))),'[]'::jsonb);
end;$$;

-- Pay, miles, hours and expenses are real work only. Test work and unclassified entries are
-- listed beside them, never added in.
create or replace function mt_private.mt_driver_operations(p_day date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_day is null or p_day>today or p_day<today-90 then raise exception 'Invalid report date';end if;
 return jsonb_build_object(
 'available',mt_private.hoc_my_driver_available(),
 'batch',coalesce((select jsonb_agg(x.id order by x.pos) from mt_private.driver_batch b cross join lateral unnest(b.order_ids) with ordinality x(id,pos) join public.mi_tierra_deliveries d on d.order_id=x.id and d.status in ('assigned','picked_up') and d.driver_accepted_attempt=d.attempt and d.assigned_driver_id=auth.uid() where b.driver_id=auth.uid()),'[]'::jsonb),
 'earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0),'tip_cents',coalesce(sum(mt_private.hoc_driver_tip_owed(order_id)),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day=p_day and not test),
 'test_earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0),'tip_cents',coalesce(sum(mt_private.hoc_driver_tip_owed(order_id)),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day=p_day and test),
 'mileage',coalesce((select jsonb_agg(jsonb_build_object('id',id,'source','odometer','mode',mode,'start_tenths',start_tenths,'end_tenths',end_tenths) order by start_tenths) from mt_private.driver_mileage where driver_id=auth.uid() and day=p_day and voided_at is null),'[]'::jsonb)||coalesce((select jsonb_agg(jsonb_build_object('id',id,'source','gps','mode',mode,'start_tenths',0,'end_tenths',miles_tenths) order by created_at) from mt_private.driver_gps_runs where driver_id=auth.uid() and day=p_day and voided_at is null),'[]'::jsonb));
end;$$;
create or replace function mt_private.mt_driver_pnl(p_start date,p_end date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_start is null or p_end is null or p_start>p_end or p_end>today or p_start<today-90 then raise exception 'Invalid report period';end if;
 return jsonb_build_object(
 'merchants',coalesce((select jsonb_agg(to_jsonb(x) order by x.merchant_id) from (select e.merchant_id,m.name,count(*) orders,sum(e.driver_cents) driver_cents,sum(mt_private.hoc_driver_tip_owed(e.order_id)) tip_cents from mt_private.driver_earnings e join mt_private.hoc_merchants m on m.slug=e.merchant_id where e.driver_id=auth.uid() and e.day between p_start and p_end and not e.test group by e.merchant_id,m.name) x),'[]'::jsonb),
 'earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0),'tip_cents',coalesce(sum(mt_private.hoc_driver_tip_owed(order_id)),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day between p_start and p_end and not test),
 'test',mt_private.hoc_driver_work(auth.uid(),p_start,p_end,'test')||jsonb_build_object('earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0),'tip_cents',coalesce(sum(mt_private.hoc_driver_tip_owed(order_id)),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day between p_start and p_end and test)),
 'unclassified',mt_private.hoc_driver_work(auth.uid(),p_start,p_end,'unclassified')||jsonb_build_object('entries',coalesce((select jsonb_agg(to_jsonb(x) order by x.day,x.kind,x.id) from (
  select 'odometer' kind,id,day,end_tenths-start_tenths amount,null::text category from mt_private.driver_mileage where driver_id=auth.uid() and day between p_start and p_end and mode='unclassified' and voided_at is null
  union all select 'gps',id,day,miles_tenths,null from mt_private.driver_gps_runs where driver_id=auth.uid() and day between p_start and p_end and mode='unclassified' and voided_at is null
  union all select 'expense',id,day,cents,category from mt_private.driver_expenses where driver_id=auth.uid() and day between p_start and p_end and mode='unclassified' and voided_at is null
  union all select 'hours',null,day,minutes,null from mt_private.driver_hours where driver_id=auth.uid() and day between p_start and p_end and mode='unclassified' and voided_at is null and minutes>0) x),'[]'::jsonb)))
 ||mt_private.hoc_driver_work(auth.uid(),p_start,p_end,'real');
end;$$;

-- From merchant-paid-proof.sql. Every delivery now posts, whether or not HOC Pay is on. It records
-- what is owed for finished work. It takes no payment and moves no money. Without it, a shop's debt
-- was missing when staff confirmed the payment, and a driver's tip was missing when HOC Pay was
-- turned off between a card payment and its delivery.
-- Deliveries from before this file are not filled in. The report keeps counting them.
create or replace function mt_private.hoc_pay_delivered() returns trigger language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries;a mt_private.hoc_pay_attempts;tip integer;fee integer:=new.driver_cents+new.hoc_cents;
begin
 select * into d from public.mi_tierra_deliveries where order_id=new.order_id;
 -- Paid to the merchant and proved by signed notices: the merchant owes HOC the fees and the tip.
 if d.payment_proof_id is not null then
  select k.tip_cents into strict tip from mt_private.hoc_checkouts k where k.order_id=new.order_id;
  perform mt_private.hoc_pay_post('delivered:'||new.order_id,new.merchant_id,new.order_id,'delivered_weekly',
   jsonb_build_object('merchant_receivable',fee+tip,'driver_payable',-new.driver_cents,'driver_tip_payable',-tip,'hoc_fee_revenue',-new.hoc_cents));
  return new;
 end if;
 -- Paid to the merchant and confirmed by its staff: the merchant owes HOC the fees.
 if d.payment_attempt_id is null and d.payment_status='confirmed' then
  perform mt_private.hoc_pay_post('delivered:'||new.order_id,new.merchant_id,new.order_id,'delivered_weekly',
   jsonb_build_object('merchant_receivable',fee,'driver_payable',-new.driver_cents,'hoc_fee_revenue',-new.hoc_cents));
  return new;
 end if;
 if d.payment_attempt_id is not null then
  select * into strict a from mt_private.hoc_pay_attempts where id=d.payment_attempt_id for update;
  if fee<>a.fee_cents then raise exception 'Delivery fee does not match payment';end if;
  perform mt_private.hoc_pay_post('delivered:'||new.order_id,new.merchant_id,new.order_id,'delivered_automatic',
   jsonb_build_object('deferred_delivery',fee-a.fee_refunded_cents,'fee_refund_cost',a.fee_refunded_cents,'driver_payable',-new.driver_cents,'hoc_fee_revenue',-new.hoc_cents,
    -- The driver is owed the tip the customer left standing when the order was handed over.
    'deferred_tip',a.tip_cents-a.tip_refunded_cents,'driver_tip_payable',a.tip_refunded_cents-a.tip_cents));
 end if;
 return new;
end;$$;
revoke all on function mt_private.hoc_pay_delivered() from public,anon,authenticated,service_role;
-- What one delivery did in the ledger. Null when it was delivered before
-- this file and never posted.
create function mt_private.hoc_delivery_ledger(p_order uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_object_agg(e.account,e.cents) from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id where j.source_key='delivered:'||p_order;
$$;
revoke all on function mt_private.hoc_delivery_ledger(uuid) from public,anon,authenticated,service_role;
-- The books export leaves test deliveries out and says how many there were. A driver is owed the
-- fee and the tip. merchantOwes, collected and refundedBefore add up to fee, tip and HOC fee.
-- Money HOC gave back is a separate HOC cost and never lowers what a driver is owed.
create or replace function mt_private.hoc_driver_earnings_source(p_start date,p_end date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501'; end if;
 if p_start is null or p_end is null or p_start>p_end or p_end>today or p_start<today-366 then
  raise exception 'Invalid reporting period'; end if;
 return (with done as materialized (select e.*,mt_private.hoc_driver_tip_owed(e.order_id) tip,mt_private.hoc_delivery_ledger(e.order_id) l from mt_private.driver_earnings e where e.day between p_start and p_end and not e.test)
 select jsonb_build_object(
  'version',2,'currency','USD','basis','earned_not_paid','testDeliveriesExcluded',(select count(*) from mt_private.driver_earnings where day between p_start and p_end and test),
  'sources',coalesce((select jsonb_agg(jsonb_build_object(
    'sourceRef','hoc:delivery:'||order_id::text,'sourceId',order_id,'entryDate',day,'driverId',driver_id,'merchantId',merchant_id,
    'driverFeeCents',driver_cents,'driverTipCents',tip,'driverEarnedCents',driver_cents+tip,'hocEarnedCents',hoc_cents,'inLedger',l is not null,
    'merchantOwesCents',case when l is not null then coalesce((l->>'merchant_receivable')::integer,0) end,
    'collectedCents',case when l is not null then coalesce((l->>'deferred_delivery')::integer,0)+coalesce((l->>'deferred_tip')::integer,0) end,
    'refundedBeforeCents',case when l is not null then coalesce((l->>'fee_refund_cost')::integer,0) end
  ) order by day,order_id) from done),'[]'::jsonb),
  'refundCosts',coalesce((select jsonb_agg(to_jsonb(x) order by x."entryDate",x."sourceRef") from
    (select 'hoc:refund:'||j.source_key "sourceRef",(j.created_at at time zone 'America/Indiana/Indianapolis')::date "entryDate",j.merchant_id "merchantId",j.order_id "orderId",
      coalesce(sum(e.cents) filter(where e.account='fee_refund_cost'),0) "feeCents",coalesce(sum(e.cents) filter(where e.account='tip_refund_cost'),0) "tipCents"
     from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id and e.account in ('fee_refund_cost','tip_refund_cost') and e.cents<>0
     where not j.test and (j.created_at at time zone 'America/Indiana/Indianapolis')::date between p_start and p_end group by j.id) x),'[]'::jsonb),
  'drivers',coalesce((select jsonb_agg(to_jsonb(x) order by x.driver_id) from
    (select e.driver_id,i.display_name,count(*) orders,sum(e.driver_cents) fee_cents,sum(e.tip) tip_cents,sum(e.driver_cents+e.tip) earned_cents
     from done e left join auth.users u on u.id=e.driver_id
     left join mt_private.driver_invited i on i.email=lower(u.email) group by e.driver_id,i.display_name) x),'[]'::jsonb)));
end;$$;
-- Same rules for the operator report. Costs count only when they are marked real.
create or replace function mt_private.hoc_network_report(p_start date,p_end date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501';end if;
 if p_start is null or p_end is null or p_start>p_end or p_end>today or p_start<today-366 then raise exception 'Invalid reporting period';end if;
 return jsonb_build_object(
 'merchants',coalesce((
  with earnings as (
   select merchant_id,count(*) filter(where not test) orders,sum(driver_cents) filter(where not test) driver_cents,sum(hoc_cents) filter(where not test) hoc_cents,sum(mt_private.hoc_driver_tip_owed(order_id)) filter(where not test) tip_cents,count(*) filter(where not test and mt_private.hoc_delivery_ledger(order_id) is null) off_ledger,count(*) filter(where test) test_orders
   from mt_private.driver_earnings where day between p_start and p_end group by merchant_id
  ), costs as (
   select merchant_id,sum(cents) filter(where mode='real') cost_cents,sum(cents) filter(where mode='unclassified') unclassified_cents from mt_private.hoc_network_costs
   where day between p_start and p_end and voided_at is null group by merchant_id
  ), refunds as (
   select j.merchant_id,sum(e.cents) cents from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id and e.account in ('fee_refund_cost','tip_refund_cost')
   where not j.test and (j.created_at at time zone 'America/Indiana/Indianapolis')::date between p_start and p_end group by 1
  ), owes as (
   -- What each merchant owes now, over all time, less recorded settlements.
   select j.merchant_id,sum(e.cents) cents from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id and e.account='merchant_receivable' where not j.test group by 1
  ), active as (
   select o.merchant_id,count(*) active_orders from public.mi_tierra_orders o
   join public.mi_tierra_deliveries d on d.order_id=o.id
   where d.status in ('new','accepted','ready','assigned','picked_up','failed','returned') group by o.merchant_id
  )
  select jsonb_agg(jsonb_build_object('merchant_id',m.slug,'name',m.name,
   'intake_enabled',m.intake_enabled,'pickup_configured',nullif(trim(m.pickup_address),'') is not null,
   'verified_staff',case when m.slug='mi-tierra' then null else
     (select count(*) from mt_private.hoc_merchant_staff s join auth.users u on u.id=s.user_id
      where s.merchant_id=m.slug and u.email_confirmed_at is not null) end,
   'active_orders',coalesce(a.active_orders,0),'orders',coalesce(e.orders,0),'test_orders',coalesce(e.test_orders,0),
   'driver_cents',coalesce(e.driver_cents,0),'tip_cents',coalesce(e.tip_cents,0),'off_ledger_orders',coalesce(e.off_ledger,0),'owes_now_cents',coalesce(w.cents,0),'refund_cost_cents',coalesce(f.cents,0),'unclassified_cost_cents',coalesce(c.unclassified_cents,0),'hoc_cents',coalesce(e.hoc_cents,0),
   'cost_cents',coalesce(c.cost_cents,0)) order by m.slug)
   from mt_private.hoc_merchants m left join earnings e on e.merchant_id=m.slug
   left join costs c on c.merchant_id=m.slug left join refunds f on f.merchant_id=m.slug left join owes w on w.merchant_id=m.slug left join active a on a.merchant_id=m.slug
 ),'[]'::jsonb),
 'costs',coalesce((select jsonb_agg(jsonb_build_object('id',id,'merchant_id',merchant_id,'day',day,'category',category,'cents',cents,'mode',mode) order by day desc,created_at desc,id)
 from mt_private.hoc_network_costs where day between p_start and p_end and voided_at is null),'[]'::jsonb));
end;$$;

-- From merchant-paid-proof.sql. Reads the stored side for orders, hours, miles and costs. Entries
-- that say neither are counted on their own, so a rate is never worked out from them.
create or replace function mt_private.hoc_weekly_scorecard(p_monday date,p_sandbox boolean default false) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;last_day date:=p_monday+6;side text:=case when p_sandbox then 'test' else 'real' end;
 t0 timestamptz:=p_monday::timestamp at time zone 'America/Indiana/Indianapolis';t1 timestamptz:=(p_monday+7)::timestamp at time zone 'America/Indiana/Indianapolis';
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501';end if;
 if p_monday is null or p_sandbox is null or extract(isodow from p_monday)<>1 or p_monday>today or p_monday<today-400 then raise exception 'Choose the Monday of a week';end if;
 return (with paid as (select r.order_id,r.merchant_id,r.provider,d.status,a.refunded_cents,(e.order_id is not null) delivered
  from mt_private.hoc_payment_receipts r left join public.mi_tierra_deliveries d on d.order_id=r.order_id
  left join mt_private.hoc_pay_attempts a on a.order_id=r.order_id and a.state='succeeded' and (a.mode='sandbox')=r.test left join mt_private.driver_earnings e on e.order_id=r.order_id
  where r.confirmed_at>=t0 and r.confirmed_at<t1 and r.test=p_sandbox),
 done as (select e.* from mt_private.driver_earnings e where e.day between p_monday and last_day and e.test=p_sandbox),
 people as (select driver_id from done union select driver_id from mt_private.driver_hours where day between p_monday and last_day and minutes>0 and mode in (side,'unclassified') and voided_at is null
  union select driver_id from mt_private.driver_mileage where day between p_monday and last_day and mode in (side,'unclassified') and voided_at is null union select driver_id from mt_private.driver_gps_runs where day between p_monday and last_day and mode in (side,'unclassified') and voided_at is null),
 drivers as (select c.code,coalesce(c.is_owner,false) is_owner,(select count(*) from done where done.driver_id=p.driver_id) deliveries,
  (select sum(minutes) from mt_private.driver_hours h where h.driver_id=p.driver_id and h.day between p_monday and last_day and h.mode=side and h.voided_at is null) minutes,
  nullif((mt_private.hoc_driver_work(p.driver_id,p_monday,last_day,side)->>'miles_tenths')::integer,0) miles_tenths,
  (mt_private.hoc_driver_work(p.driver_id,p_monday,last_day,'unclassified')->>'minutes')::integer unclassified_minutes,(mt_private.hoc_driver_work(p.driver_id,p_monday,last_day,'unclassified')->>'miles_tenths')::integer unclassified_miles_tenths
  from people p left join mt_private.hoc_driver_codes c on c.driver_id=p.driver_id)
 select jsonb_build_object('week',p_monday,'sandbox',p_sandbox,'complete',today>last_day,'owner_known',exists(select 1 from mt_private.hoc_driver_codes where is_owner),
 'paid_orders',(select count(*) from paid),
 -- The fee is one dollar per order by a database rule, so charged is orders times 100.
 'hoc_fee_charged_cents',(select count(*)*100 from paid),
 'hoc_fee_earned_cents',(select coalesce(sum(hoc_cents),0) from done),
 'driver_fee_earned_cents',(select coalesce(sum(driver_cents),0) from done),'driver_tip_earned_cents',(select coalesce(sum(mt_private.hoc_driver_tip_owed(order_id)),0) from done),
 'delivered_of_paid',(select count(*) from paid where delivered),
 'ended_undelivered',(select count(*) from paid where not delivered and status in ('returned','cancelled')),
 'still_open',(select count(*) from paid where not delivered and status not in ('returned','cancelled')),
 'outcome_unknown',(select count(*) from paid where not delivered and status is null),
 'customer_refunds_cents',(select coalesce(sum(refunded_cents),0) from paid where refunded_cents is not null),
 'refunds_not_tracked_orders',(select count(*) from paid where refunded_cents is null),
 -- What HOC gave back this week, whichever week the order was paid in.
 'hoc_refunds_cents',(select -coalesce(sum(e.cents),0) from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id and e.account='processor_balance' where j.kind='fee_refund' and j.created_at>=t0 and j.created_at<t1 and j.test=p_sandbox),
 -- Entered by hand from real statements. Null means nobody has entered any yet.
 'hoc_processing_cents',(select sum(cents) from mt_private.hoc_network_costs where category='processing' and day between p_monday and last_day and mode=side and voided_at is null),
 'hoc_other_cost_cents',(select sum(cents) from mt_private.hoc_network_costs where category<>'processing' and day between p_monday and last_day and mode=side and voided_at is null),
 'unclassified_cost_cents',(select coalesce(sum(cents),0) from mt_private.hoc_network_costs where day between p_monday and last_day and mode='unclassified' and voided_at is null),
 'merchants',(select coalesce(jsonb_agg(jsonb_build_object('merchant_id',m.slug,'paid_orders',(select count(*) from paid where merchant_id=m.slug),'deliveries',(select count(*) from done where merchant_id=m.slug)) order by m.slug),'[]') from mt_private.hoc_merchants m),
 'drivers',(select coalesce(jsonb_agg(to_jsonb(x) order by x.code nulls last),'[]') from drivers x)));
end;$$;

-- Proof that no old row was lost or changed. Any difference undoes the whole file.
do $$
begin
 if (select rows from pg_temp.hoc_before) is distinct from pg_temp.hoc_rows() then raise exception 'Old records changed during classification. Nothing was changed.';end if;
end;$$;
drop function pg_temp.hoc_rows();
commit;
