-- Draft SQL proof. Run after scheduled-dispatch.sql in a disposable DB, not production.
\set ON_ERROR_STOP on
begin;
select test.assert_true(not (select enabled from mt_private.hoc_schedule_config where singleton),'scheduled config disabled');
select test.assert_true(mt_private.hoc_off_peak_window('2027-01-04 11:00-05','2027-01-04 11:30-05'),'window ends exactly at peak');
select test.assert_true(not mt_private.hoc_off_peak_window('2027-01-04 11:29-05','2027-01-04 11:30:00.001-05'),'tiny overlap rejected');
select test.assert_true(not mt_private.hoc_off_peak_window('2027-01-04 12:59:59-05','2027-01-04 13:01-05'),'peak end overlap rejected');
select test.assert_true(mt_private.hoc_off_peak_window('2027-01-04 13:00-05','2027-01-04 13:30-05'),'post peak accepted');
select test.assert_true(not mt_private.hoc_off_peak_window('2027-07-01 15:29:59+00','2027-07-01 15:31+00'),'summer local timezone');
select test.assert_true(mt_private.hoc_off_peak_window('2027-07-01 17:00+00','2027-07-01 17:30+00'),'summer post peak');
select test.assert_true(not mt_private.hoc_off_peak_window(null,'2027-07-01 17:30+00'),'missing route fails closed');
select test.assert_true(not mt_private.hoc_off_peak_window('2027-07-01 17:00+00','2027-07-01 21:01+00'),'overlong route fails closed');
select test.assert_true(not has_function_privilege('anon','public.hoc_confirm_scheduled_pickup(uuid,timestamptz)','EXECUTE'),'anonymous cannot confirm');
select test.assert_true(not has_function_privilege('authenticated','public.hoc_set_scheduled_plan(uuid,timestamptz,timestamptz)','EXECUTE'),'nonservice cannot mint route');
select test.assert_true(not has_table_privilege('service_role','mt_private.hoc_schedule_config','UPDATE'),'service cannot enable scheduled config');

-- Behavior of a whole order. This transaction only: the price limits belong to the pricing
-- migration, and the lunch clock is fixed so the result does not depend on when this runs.
alter table public.mi_tierra_deliveries drop constraint if exists mi_tierra_deliveries_distance_meters_check,drop constraint if exists mi_tierra_deliveries_check,drop constraint if exists hoc_delivery_price;
create or replace function mt_private.hoc_off_peak_window(p_start timestamptz,p_end timestamptz) returns boolean language sql stable set search_path='' as $$select p_end-p_start<=interval '4 hours'$$;
create function pg_temp.denied(p_sql text,p_want text,p_label text) returns void language plpgsql as $$begin begin execute p_sql;exception when others then if sqlerrm not like '%'||p_want||'%' then raise exception 'FAIL %: %',p_label,sqlerrm;end if;raise notice 'PASS denied: %',p_label;return;end;raise exception 'FAIL allowed: %',p_label;end$$;
create function pg_temp.place(p_created interval,p_pickup interval,p_meters integer default 13000,p_subtotal integer default 5000) returns text language plpgsql as $$
declare i uuid;begin
 insert into public.mi_tierra_orders(request_id,merchant_id,customer_name,customer_phone,pickup_time,order_items,subtotal_cents,created_at) values(gen_random_uuid(),'mi-tierra','Sample guest','+18125550166',now()+p_pickup,'[{"id":"test","name":"Sample food","qty":1}]',p_subtotal,now()+p_created) returning id into i;
 insert into public.mi_tierra_deliveries(order_id,address,city,state,zip,distance_meters,driver_fee_cents,hoc_fee_cents,events) values(i,'12 Fictional Street','Columbus','IN','47201',p_meters,2000,100,'[]');return i;end$$;
create function pg_temp.v(p text) returns uuid language sql as $$select current_setting('test.sd.'||p)::uuid$$;
create function pg_temp.plan(p text,p_end interval default '20 minutes') returns text language sql as $$select format('select public.hoc_set_scheduled_plan(%L,%L,%L)',id,pickup_time-interval '35 minutes',pickup_time+p_end) from public.mi_tierra_orders where id=pg_temp.v(p)$$;
create function pg_temp.pay(p text) returns text language sql as $$select format('select public.hoc_payment_action(%L,''confirm'',''square'',%L,7100,2100)',pg_temp.v(p),'SCHEDULED-'||p)$$;
create function pg_temp.confirm(p text) returns text language sql as $$select format('select public.hoc_confirm_scheduled_pickup(%L,%L)',id,pickup_time) from public.mi_tierra_orders where id=pg_temp.v(p)$$;
create function pg_temp.act(p text,p_event text,p_attempt integer) returns text language sql as $$select format('select public.mt_delivery_action(%L,%L,%s,null,true)',pg_temp.v(p),p_event,p_attempt)$$;
create function pg_temp.who(p integer) returns void language sql as $$select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000000'||p,true)$$;
create function pg_temp.switch(p boolean) returns void language sql as $$update mt_private.hoc_schedule_config set enabled=p$$;
-- Moves an order's clock back as if time had passed. No delivery row changes.
create function pg_temp.shift(p text,p_by interval) returns void language plpgsql as $$begin
 update public.mi_tierra_orders set pickup_time=pickup_time-p_by,created_at=created_at-p_by where id=pg_temp.v(p);
 update mt_private.hoc_scheduled_plans set pickup_at=pickup_at-p_by,route_start=route_start-p_by,route_end=route_end-p_by,confirmed_at=confirmed_at-p_by where order_id=pg_temp.v(p);end$$;

select pg_temp.denied($q$select pg_temp.place('0','6 hours')$q$,'Scheduled delivery disabled','intake while the switch is off');
select pg_temp.switch(true);
select pg_temp.denied($q$select pg_temp.place('0','6 hours',13000,4999)$q$,'ineligible','under fifty dollars');
select pg_temp.denied($q$select pg_temp.place('0','119 minutes')$q$,'ineligible','under two hours');
select pg_temp.denied($q$select pg_temp.place('0','6 hours',16094)$q$,'Outside HOC territory','over ten miles');
select set_config('test.sd.'||k,pg_temp.place('-1 hour','90 minutes'),true) from unnest(array['a','b','c','d']) k;
select pg_temp.who(1);
select pg_temp.denied(pg_temp.pay('a'),'Verified scheduled plan required','payment without a plan');
do $$declare k text;begin foreach k in array array['a','b','c'] loop execute pg_temp.plan(k);execute pg_temp.plan(k);end loop;end$$;
select pg_temp.denied(pg_temp.plan('a','25 minutes'),'Plan changed','a different plan later');
do $$begin execute pg_temp.pay('a');end$$;
select pg_temp.who(2);select pg_temp.denied(pg_temp.confirm('a'),'unavailable','another merchant confirms');
select pg_temp.who(4);select pg_temp.denied(pg_temp.confirm('a'),'unavailable','a driver confirms');
select public.mt_driver_set_available(true);

-- The switch goes off. Money may already be taken for b, and a is paid.
select pg_temp.switch(false);select pg_temp.who(1);
select pg_temp.denied($q$select pg_temp.place('0','6 hours')$q$,'Scheduled delivery disabled','new intake after the switch goes off');
select pg_temp.denied(pg_temp.plan('d'),'Scheduled delivery disabled','new plan after the switch goes off');
select pg_temp.denied(pg_temp.pay('d'),'Verified scheduled plan required','payment without a plan after the switch goes off');
select pg_temp.denied(pg_temp.confirm('c'),'Scheduled delivery disabled','unpaid order confirmed after the switch goes off');
do $$begin execute pg_temp.pay('b');execute pg_temp.confirm('a');execute pg_temp.confirm('a');execute pg_temp.act('a','accepted',0);execute pg_temp.act('a','ready',0);execute pg_temp.act('b','accepted',0);execute pg_temp.act('b','ready',0);end$$;
select test.assert_true((select bool_and(payment_status='confirmed') from public.mi_tierra_deliveries where order_id in (pg_temp.v('a'),pg_temp.v('b'))),'a planned payment is still recorded after the switch goes off');
select pg_temp.denied(pg_temp.act('a','assigned',0),'not ready','dispatch before the route window');
select pg_temp.shift('a','60 minutes'),pg_temp.shift('b','60 minutes');
select pg_temp.denied(pg_temp.act('b','assigned',0),'not ready','dispatch without merchant confirmation');
select pg_temp.denied(pg_temp.confirm('b'),'deadline missed','confirmation inside the last hour');
do $$begin execute pg_temp.act('a','assigned',0);end$$;
select pg_temp.who(4);select test.assert_true(public.mt_driver_offer(pg_temp.v('a'),1,true),'paid order is dispatched and claimed with the switch off');
-- Late, but inside the approved route.
select pg_temp.shift('a','31 minutes');
select test.assert_true((select pickup_time<now() from public.mi_tierra_orders where id=pg_temp.v('a')),'pickup time has passed');
savepoint late;do $$begin execute pg_temp.act('a','picked_up',1);execute pg_temp.act('a','handed_off',1);end$$;
select test.assert_true((select status='handed_off' from public.mi_tierra_deliveries where order_id=pg_temp.v('a')),'late pickup inside the route, then handoff');rollback to late;
savepoint claim;select public.mt_driver_offer(pg_temp.v('a'),1,false);select public.mt_driver_set_available(true);select pg_temp.who(1);
do $$begin if (select status from public.mi_tierra_deliveries where order_id=pg_temp.v('a'))='ready' then perform pg_temp.denied(pg_temp.act('a','assigned',1),'not ready','dispatch after the pickup time');else perform pg_temp.who(4);perform pg_temp.denied(format('select public.mt_driver_offer(%L,1,true)',pg_temp.v('a')),'not ready','claim after the pickup time');end if;end$$;rollback to claim;
select pg_temp.who(4);savepoint tamper;update public.mi_tierra_orders set pickup_time=pickup_time+interval '5 minutes' where id=pg_temp.v('a');
select pg_temp.denied(pg_temp.act('a','picked_up',1),'Verified scheduled plan required','pickup after the order time was altered');rollback to tamper;
select pg_temp.shift('a','20 minutes');select pg_temp.denied(pg_temp.act('a','picked_up',1),'not ready','pickup after the approved route ends');
rollback;
