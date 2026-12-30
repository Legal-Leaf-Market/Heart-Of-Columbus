-- Keeps test money apart from real money. Apply after merchant-paid-proof.sql.
-- Every receipt, driver earning and ledger journal says whether it is test money. The database
-- decides from the payment's own proof, never the caller, and it never changes afterwards.
-- Totals, settlements and exports read one side only. Nothing is deleted. Existing rows are
-- classified below, and the whole file is undone if any count or amount would change.
begin;
lock table mt_private.hoc_payment_receipts,mt_private.driver_earnings,mt_private.hoc_pay_journals,mt_private.hoc_pay_entries in share row exclusive mode;
create temporary table hoc_before on commit drop as select (select count(*) from mt_private.hoc_payment_receipts) receipts,
 (select count(*) from mt_private.driver_earnings) earnings,(select coalesce(sum(driver_cents+hoc_cents),0) from mt_private.driver_earnings) earned,
 (select count(*) from mt_private.hoc_pay_journals) journals,(select count(*) from mt_private.hoc_pay_entries) entries,(select coalesce(sum(abs(cents)),0) from mt_private.hoc_pay_entries) moved;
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

-- The driver's offer says when an order is a test.
create or replace function mt_private.mt_driver_jobs() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'merchant_id',m.slug,'merchant_name',m.name,'pickup_address',d.pickup_address,'order_number',o.order_number,'customer_name',case when d.assigned_driver_id=auth.uid() then o.customer_name else null end,'customer_phone',case when d.assigned_driver_id=auth.uid() then o.customer_phone else null end,'pickup_time',o.pickup_time,'order_items',case when d.assigned_driver_id=auth.uid() then o.order_items else '[]'::jsonb end,'subtotal_cents',case when d.assigned_driver_id=auth.uid() then o.subtotal_cents else null end,'delivery',jsonb_build_object('address',case when d.assigned_driver_id=auth.uid() then d.address else null end,'city',case when d.assigned_driver_id=auth.uid() then d.city else null end,'state',case when d.assigned_driver_id=auth.uid() then d.state else null end,'zip',case when d.assigned_driver_id=auth.uid() then d.zip else null end,'notes',case when d.assigned_driver_id=auth.uid() then d.notes else null end,'distance_meters',d.distance_meters,'driver_fee_cents',d.driver_fee_cents,'tip_cents',mt_private.hoc_driver_tip_left(d.order_id),'test',coalesce((select r.test from mt_private.hoc_payment_receipts r where r.order_id=d.order_id),false),'status',d.status,'attempt',d.attempt,'driver_accepted',coalesce(d.assigned_driver_id=auth.uid() and d.driver_accepted_attempt=d.attempt,false))) order by o.pickup_time) from public.mi_tierra_deliveries d join public.mi_tierra_orders o on o.id=d.order_id join mt_private.hoc_merchants m on m.slug=o.merchant_id where d.attempt>0 and ((d.assigned_driver_id=auth.uid() and d.status in ('assigned','picked_up','failed')) or (d.assigned_driver_id is null and d.status='assigned' and mt_private.hoc_my_driver_available()))),'[]'::jsonb);
end;$$;

-- Driver pay is real deliveries only. Test deliveries are listed beside it, never added in.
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
 'mileage',coalesce((select jsonb_agg(jsonb_build_object('id',id,'source','odometer','start_tenths',start_tenths,'end_tenths',end_tenths) order by start_tenths) from mt_private.driver_mileage where driver_id=auth.uid() and day=p_day and voided_at is null),'[]'::jsonb)||coalesce((select jsonb_agg(jsonb_build_object('id',id,'source','gps','start_tenths',0,'end_tenths',miles_tenths) order by created_at) from mt_private.driver_gps_runs where driver_id=auth.uid() and day=p_day and voided_at is null),'[]'::jsonb));
end;$$;
create or replace function mt_private.mt_driver_pnl(p_start date,p_end date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_start is null or p_end is null or p_start>p_end or p_end>today or p_start<today-90 then raise exception 'Invalid report period';end if;
 return jsonb_build_object(
 'merchants',coalesce((select jsonb_agg(to_jsonb(x) order by x.merchant_id) from (select e.merchant_id,m.name,count(*) orders,sum(e.driver_cents) driver_cents,sum(mt_private.hoc_driver_tip_owed(e.order_id)) tip_cents from mt_private.driver_earnings e join mt_private.hoc_merchants m on m.slug=e.merchant_id where e.driver_id=auth.uid() and e.day between p_start and p_end and not e.test group by e.merchant_id,m.name) x),'[]'::jsonb),
 'earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0),'tip_cents',coalesce(sum(mt_private.hoc_driver_tip_owed(order_id)),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day between p_start and p_end and not test),
 'test_earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0),'tip_cents',coalesce(sum(mt_private.hoc_driver_tip_owed(order_id)),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day between p_start and p_end and test),
 'miles_tenths',(select coalesce(sum(end_tenths-start_tenths),0) from mt_private.driver_mileage where driver_id=auth.uid() and day between p_start and p_end and voided_at is null)+(select coalesce(sum(miles_tenths),0) from mt_private.driver_gps_runs where driver_id=auth.uid() and day between p_start and p_end and voided_at is null),
 'minutes',(select coalesce(sum(minutes),0) from mt_private.driver_hours where driver_id=auth.uid() and day between p_start and p_end),
 'expenses',coalesce((select jsonb_agg(jsonb_build_object('id',id,'day',day,'category',category,'cents',cents) order by day,created_at) from mt_private.driver_expenses where driver_id=auth.uid() and day between p_start and p_end and voided_at is null),'[]'::jsonb));
end;$$;

-- The books export and the operator report leave test deliveries out and say how many there were.
create or replace function mt_private.hoc_driver_earnings_source(p_start date,p_end date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501'; end if;
 if p_start is null or p_end is null or p_start>p_end or p_end>today or p_start<today-366 then
  raise exception 'Invalid reporting period'; end if;
 return jsonb_build_object(
  'currency','USD','basis','earned_not_paid','testDeliveriesExcluded',(select count(*) from mt_private.driver_earnings where day between p_start and p_end and test),
  'sources',coalesce((select jsonb_agg(jsonb_build_object(
    'sourceRef','hoc:delivery:'||order_id::text,'sourceId',order_id,'entryDate',day,
    'driverId',driver_id,'merchantId',merchant_id,'driverEarnedCents',driver_cents,'hocEarnedCents',hoc_cents
  ) order by day,order_id) from mt_private.driver_earnings where day between p_start and p_end and not test),'[]'::jsonb),
  'drivers',coalesce((select jsonb_agg(to_jsonb(x) order by x.driver_id) from
    (select e.driver_id,i.display_name,count(*) orders,sum(e.driver_cents) earned_cents
     from mt_private.driver_earnings e left join auth.users u on u.id=e.driver_id
     left join mt_private.driver_invited i on i.email=lower(u.email)
     where e.day between p_start and p_end and not e.test group by e.driver_id,i.display_name) x),'[]'::jsonb));
end;$$;
create or replace function mt_private.hoc_network_report(p_start date,p_end date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501';end if;
 if p_start is null or p_end is null or p_start>p_end or p_end>today or p_start<today-366 then raise exception 'Invalid reporting period';end if;
 return jsonb_build_object(
 'merchants',coalesce((
  with earnings as (
   select merchant_id,count(*) filter(where not test) orders,sum(driver_cents) filter(where not test) driver_cents,sum(hoc_cents) filter(where not test) hoc_cents,count(*) filter(where test) test_orders
   from mt_private.driver_earnings where day between p_start and p_end group by merchant_id
  ), costs as (
   select merchant_id,sum(cents) cost_cents from mt_private.hoc_network_costs
   where day between p_start and p_end and voided_at is null group by merchant_id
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
   'driver_cents',coalesce(e.driver_cents,0),'hoc_cents',coalesce(e.hoc_cents,0),
   'cost_cents',coalesce(c.cost_cents,0)) order by m.slug)
   from mt_private.hoc_merchants m left join earnings e on e.merchant_id=m.slug
   left join costs c on c.merchant_id=m.slug left join active a on a.merchant_id=m.slug
 ),'[]'::jsonb),
 'costs',coalesce((select jsonb_agg(jsonb_build_object('id',id,'merchant_id',merchant_id,'day',day,'category',category,'cents',cents) order by day desc,created_at desc,id)
 from mt_private.hoc_network_costs where day between p_start and p_end and voided_at is null),'[]'::jsonb));
end;$$;

-- From merchant-paid-proof.sql. Reads the stored side instead of working it out again.
create or replace function mt_private.hoc_weekly_scorecard(p_monday date,p_sandbox boolean default false) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;last_day date:=p_monday+6;
 t0 timestamptz:=p_monday::timestamp at time zone 'America/Indiana/Indianapolis';t1 timestamptz:=(p_monday+7)::timestamp at time zone 'America/Indiana/Indianapolis';
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501';end if;
 if p_monday is null or p_sandbox is null or extract(isodow from p_monday)<>1 or p_monday>today or p_monday<today-400 then raise exception 'Choose the Monday of a week';end if;
 return (with paid as (select r.order_id,r.merchant_id,r.provider,d.status,a.refunded_cents,(e.order_id is not null) delivered
  from mt_private.hoc_payment_receipts r left join public.mi_tierra_deliveries d on d.order_id=r.order_id
  left join mt_private.hoc_pay_attempts a on a.order_id=r.order_id and a.state='succeeded' and (a.mode='sandbox')=r.test left join mt_private.driver_earnings e on e.order_id=r.order_id
  where r.confirmed_at>=t0 and r.confirmed_at<t1 and r.test=p_sandbox),
 done as (select e.* from mt_private.driver_earnings e where e.day between p_monday and last_day and e.test=p_sandbox),
 people as (select driver_id from done union select driver_id from mt_private.driver_hours where day between p_monday and last_day and minutes>0
  union select driver_id from mt_private.driver_mileage where day between p_monday and last_day and voided_at is null union select driver_id from mt_private.driver_gps_runs where day between p_monday and last_day and voided_at is null),
 drivers as (select c.code,coalesce(c.is_owner,false) is_owner,(select count(*) from done where done.driver_id=p.driver_id) deliveries,
  (select sum(minutes) from mt_private.driver_hours h where h.driver_id=p.driver_id and h.day between p_monday and last_day) minutes,
  nullif(coalesce((select sum(end_tenths-start_tenths) from mt_private.driver_mileage m where m.driver_id=p.driver_id and m.day between p_monday and last_day and m.voided_at is null),0)
   +coalesce((select sum(miles_tenths) from mt_private.driver_gps_runs g where g.driver_id=p.driver_id and g.day between p_monday and last_day and g.voided_at is null),0),0) miles_tenths
  from people p left join mt_private.hoc_driver_codes c on c.driver_id=p.driver_id)
 select jsonb_build_object('week',p_monday,'sandbox',p_sandbox,'complete',today>last_day,'owner_known',exists(select 1 from mt_private.hoc_driver_codes where is_owner),
 'paid_orders',(select count(*) from paid),
 -- The fee is one dollar per order by a database rule, so charged is orders times 100.
 'hoc_fee_charged_cents',(select count(*)*100 from paid),
 'hoc_fee_earned_cents',(select coalesce(sum(hoc_cents),0) from done),
 'driver_fee_earned_cents',(select coalesce(sum(driver_cents),0) from done),
 'delivered_of_paid',(select count(*) from paid where delivered),
 'ended_undelivered',(select count(*) from paid where not delivered and status in ('returned','cancelled')),
 'still_open',(select count(*) from paid where not delivered and status not in ('returned','cancelled')),
 'outcome_unknown',(select count(*) from paid where not delivered and status is null),
 'customer_refunds_cents',(select coalesce(sum(refunded_cents),0) from paid where refunded_cents is not null),
 'refunds_not_tracked_orders',(select count(*) from paid where refunded_cents is null),
 -- What HOC gave back this week, whichever week the order was paid in.
 'hoc_refunds_cents',(select -coalesce(sum(e.cents),0) from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id and e.account='processor_balance' where j.kind='fee_refund' and j.created_at>=t0 and j.created_at<t1 and j.test=p_sandbox),
 -- Entered by hand from real statements. Null means nobody has entered any yet.
 'hoc_processing_cents',case when p_sandbox then null else (select sum(cents) from mt_private.hoc_network_costs where category='processing' and day between p_monday and last_day and voided_at is null) end,
 'hoc_other_cost_cents',case when p_sandbox then null else (select sum(cents) from mt_private.hoc_network_costs where category<>'processing' and day between p_monday and last_day and voided_at is null) end,
 'merchants',(select coalesce(jsonb_agg(jsonb_build_object('merchant_id',m.slug,'paid_orders',(select count(*) from paid where merchant_id=m.slug),'deliveries',(select count(*) from done where merchant_id=m.slug)) order by m.slug),'[]') from mt_private.hoc_merchants m),
 'drivers',(select coalesce(jsonb_agg(to_jsonb(x) order by x.code nulls last),'[]') from drivers x)));
end;$$;

-- Proof that nothing was lost or changed. Any difference undoes the whole file.
do $$
declare b record;
begin
 select * into b from pg_temp.hoc_before;
 if (b.receipts,b.earnings,b.earned,b.journals,b.entries,b.moved) is distinct from ((select count(*) from mt_private.hoc_payment_receipts),(select count(*) from mt_private.driver_earnings),
  (select coalesce(sum(driver_cents+hoc_cents),0) from mt_private.driver_earnings),(select count(*) from mt_private.hoc_pay_journals),(select count(*) from mt_private.hoc_pay_entries),(select coalesce(sum(abs(cents)),0) from mt_private.hoc_pay_entries)) then
  raise exception 'Money records changed during classification. Nothing was changed.';end if;
end;$$;
commit;
