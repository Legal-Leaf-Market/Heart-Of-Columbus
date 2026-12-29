\set ON_ERROR_STOP on
-- Run only after the existing disposable DB fixture and the draft audit migration.
begin;
insert into auth.users values
 ('00000000-0000-4000-8000-000000000041','audit-driver@example.test',now()),
 ('00000000-0000-4000-8000-000000000042','audit-operator@example.test',now()),
 ('00000000-0000-4000-8000-000000000043','audit-other@example.test',now());
insert into mt_private.driver_invited(email) values ('audit-driver@example.test'),('audit-other@example.test');
insert into mt_private.hoc_network_operators values ('00000000-0000-4000-8000-000000000042');
update mt_private.hoc_merchants set pickup_address='Synthetic pickup',intake_enabled=true where slug='mi-tierra';
set local role service_role;
select public.mt_place_delivery('{"request_id":"30000000-0000-4000-8000-000000000041","external_ref":"AUDIT-TEST-41","customer_name":"Sample guest","customer_phone":"+18125550190","subtotal_cents":2000,"order_items":[{"id":"test","name":"Sample food","qty":1}]}'::jsonb||jsonb_build_object('pickup_time',now()),'{"address":"12 Fictional Street","city":"Columbus","state":"IN","zip":"47201","distance_meters":6035,"driver_fee_cents":750,"hoc_fee_cents":100}'::jsonb);
select set_config('test.audit.order',(select id::text from public.mi_tierra_orders where request_id='30000000-0000-4000-8000-000000000041'),true);
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000041',true);
select public.mt_driver_set_available(true);
select test.assert_true(public.hoc_driver_attest_coverage('available_driving_started','40000000-0000-4000-8000-000000000041'),'availability attest');
select test.assert_true(public.hoc_driver_attest_coverage('available_driving_started','40000000-0000-4000-8000-000000000041'),'attestation retry');
select test.expect_error($q$select public.hoc_driver_attest_coverage('service_driving_started','40000000-0000-4000-8000-000000000042',current_setting('test.audit.order')::uuid,1)$q$,'cannot attest service without claim');
select test.assert_true(public.hoc_driver_attest_coverage('available_driving_ended','40000000-0000-4000-8000-000000000043'),'availability driving ended');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select public.hoc_payment_action(current_setting('test.audit.order')::uuid,'confirm','other-pos','AUDIT-RECEIPT-1',2850,850);
select public.mt_delivery_action(current_setting('test.audit.order')::uuid,'accepted',0);
select public.mt_delivery_action(current_setting('test.audit.order')::uuid,'ready',0);
select public.mt_delivery_action(current_setting('test.audit.order')::uuid,'assigned',0);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000041',true);
select public.mt_driver_offer(current_setting('test.audit.order')::uuid,1,true);
select public.mt_driver_offer(current_setting('test.audit.order')::uuid,1,true);
reset role;
select test.assert_true((select count(*)=1 from mt_private.hoc_driver_coverage_events where order_id=current_setting('test.audit.order')::uuid and kind='delivery_claimed'),'one observed claim');
select test.assert_true(not exists(select 1 from mt_private.hoc_driver_coverage_events where order_id=current_setting('test.audit.order')::uuid and kind='service_driving_started'),'claim is not service start');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000043',true);
select test.expect_error($q$select public.hoc_driver_attest_coverage('service_driving_started','40000000-0000-4000-8000-000000000042',current_setting('test.audit.order')::uuid,1)$q$,'cross-driver service denied');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000041',true);
select test.assert_true(public.hoc_driver_attest_coverage('service_driving_started','40000000-0000-4000-8000-000000000042',current_setting('test.audit.order')::uuid,1),'explicit start');
select test.expect_error($q$select public.hoc_driver_attest_coverage('service_driving_ended','40000000-0000-4000-8000-000000000044')$q$,'cannot end while custody remains');
select test.assert_true(public.hoc_driver_attest_coverage('arrived_at_pickup','40000000-0000-4000-8000-000000000045',current_setting('test.audit.order')::uuid,1),'arrival');
select public.mt_delivery_action(current_setting('test.audit.order')::uuid,'picked_up',1);
select public.mt_delivery_action(current_setting('test.audit.order')::uuid,'handed_off',1,null,true);
select test.assert_true(public.hoc_driver_attest_coverage('service_driving_ended','40000000-0000-4000-8000-000000000044'),'explicit end');
select public.mt_driver_set_available(false);
select test.expect_error($q$select public.hoc_coverage_incident_evidence('00000000-0000-4000-8000-000000000041',clock_timestamp(),'CASE_TEST')$q$,'driver cannot export');
select test.expect_error($q$delete from mt_private.hoc_driver_coverage_events$q$,'driver cannot delete audit');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000042',true);
select set_config('test.audit.export',public.hoc_coverage_incident_evidence('00000000-0000-4000-8000-000000000041',clock_timestamp(),'CASE_TEST')::text,true);
select test.assert_true(current_setting('test.audit.export')::jsonb->>'kind'='raw_evidence_not_coverage_determination','export not coverage determination');
select test.assert_true((current_setting('test.audit.export')::jsonb->>'window_not_elapsed')::boolean,'open incident window flagged');
select test.assert_true(not (current_setting('test.audit.export') like '%Fictional Street%' or current_setting('test.audit.export') like '%request_token%' or current_setting('test.audit.export') like '%Sample guest%'),'no customer details or request token');
reset role;
select test.assert_true((select count(*)=1 from mt_private.hoc_coverage_export_log where case_ref='CASE_TEST'),'operator export logged');
select test.assert_true((select count(*)=1 from mt_private.hoc_driver_coverage_events where request_token='40000000-0000-4000-8000-000000000041'),'idempotent audit row');
select test.expect_error($q$update mt_private.hoc_driver_coverage_events set recorded_at=now()$q$,'owner cannot rewrite through normal DML');
select test.expect_error($q$truncate mt_private.hoc_driver_coverage_events$q$,'owner cannot truncate through normal DML');
select test.assert_true(not has_function_privilege('anon','public.hoc_coverage_incident_evidence(uuid,timestamptz,text)','EXECUTE'),'anon export denied');
select test.assert_true(not has_function_privilege('service_role','public.hoc_driver_attest_coverage(text,uuid,uuid,integer)','EXECUTE'),'service role cannot impersonate driver');
rollback;
