-- Isolated DB only. Assert clean fallback, and test the push-compatible shape.
begin;
-- Synthetic private tenant. No real business address, contact, or order.
insert into mt_private.hoc_merchants(slug,name,pickup_address,intake_enabled) values ('test-kitchen','Test Kitchen','Test Origin',true);
insert into mt_private.hoc_merchant_staff values ('test-kitchen','00000000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
select public.mt_driver_set_available(true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select test.assert_true((public.hoc_merchant_config('test-kitchen')->>'driver_online')::boolean,'fresh foreground driver is available');
select test.expect_error($q$select mt_private.hoc_driver_available()$q$,'internal availability not callable directly');
reset role;
-- On clean repository proof, synthesize just the push shape in this transaction.
-- On an isolated clone with push installed, use the actual schema.
do $$begin
 if to_regclass('mt_private.driver_push_device') is null then
  alter table mt_private.driver_presence add column background_until timestamptz;
  create table mt_private.driver_push_device(driver_id uuid primary key, subscription jsonb, verified_at timestamptz);
 end if;
end;$$;
insert into mt_private.driver_push_device(driver_id,subscription,verified_at) values('00000000-0000-4000-8000-000000000004','{}',null);
update mt_private.driver_presence set heartbeat_at=now()-interval '4 minutes',background_until=now()+interval '5 minutes' where driver_id='00000000-0000-4000-8000-000000000004';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select test.assert_true(not (public.hoc_merchant_config('test-kitchen')->>'driver_online')::boolean,'unverified background driver remains offline');
reset role;
update mt_private.driver_push_device set verified_at=now() where driver_id='00000000-0000-4000-8000-000000000004';
set local role authenticated;
select test.assert_true((public.hoc_merchant_config('test-kitchen')->>'driver_online')::boolean,'verified background availability preserved');
reset role;
update mt_private.driver_presence set background_until=now()-interval '1 minute' where driver_id='00000000-0000-4000-8000-000000000004';
set local role authenticated;
select test.assert_true(not (public.hoc_merchant_config('test-kitchen')->>'driver_online')::boolean,'expired background window remains offline');
reset role;
update mt_private.driver_presence set background_until=now()+interval '5 minutes' where driver_id='00000000-0000-4000-8000-000000000004';
set local role service_role;
select set_config('test.order',public.hoc_external_delivery('test-kitchen','00000000-0000-4000-8000-000000000002',
 jsonb_build_object('external_ref','SYNTHETIC-ORDER','request_id','20000000-0000-4000-8000-000000000099','customer_name','Synthetic Name','customer_phone','+18125550123','pickup_time',now(),'subtotal_cents',1000,'paid',true),
 '{"address":"Synthetic Destination","city":"Columbus","zip":"47201","distance_meters":6035,"driver_fee_cents":750,"hoc_fee_cents":100,"pickup_address":"Test Origin"}'::jsonb)->>'id',true);
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select public.mt_delivery_action(current_setting('test.order')::uuid,'accepted',0);
select public.mt_delivery_action(current_setting('test.order')::uuid,'ready',0);
select public.mt_delivery_action(current_setting('test.order')::uuid,'assigned',0);
reset role;
select test.assert_true((select status='assigned' from public.mi_tierra_deliveries where order_id=current_setting('test.order')::uuid),'verified background driver receives cross-tenant dispatch');
do $$begin
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='mi_tierra_deliveries' and column_name='driver_alert_status') then
  if not exists(select 1 from public.mi_tierra_deliveries where order_id=current_setting('test.order')::uuid and driver_alert_status='pending') then raise exception 'Push reset trigger failed';end if;
  raise notice 'PASS: actual push offer trigger remains installed';
 end if;
end;$$;
rollback;
