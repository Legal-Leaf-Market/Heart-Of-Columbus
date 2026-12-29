\set ON_ERROR_STOP on
-- Disposable database only. Every account, card and payment here is invented.
begin;
insert into auth.users values ('00000000-0000-4000-8000-000000000007','operator@example.test',now()),('00000000-0000-4000-8000-000000000008','buyer@example.test',now()),('00000000-0000-4000-8000-000000000009','other-buyer@example.test',now()) on conflict do nothing;
insert into mt_private.hoc_network_operators values('00000000-0000-4000-8000-000000000007') on conflict do nothing;
insert into mt_private.hoc_merchant_staff values('cookie-paradise','00000000-0000-4000-8000-000000000002') on conflict do nothing;
create function test.place(p_n text) returns uuid language plpgsql as $$
declare r uuid:=('40000000-0000-4000-8000-0000000000'||p_n)::uuid;begin
 perform public.mt_place_delivery(jsonb_build_object('request_id',r,'customer_name','Sample guest','customer_phone','+181255501'||p_n,'pickup_time',now(),'subtotal_cents',3000,'order_items',jsonb_build_array(jsonb_build_object('id','test','name','Sample food','qty',1))),
  '{"address":"12 Fictional Street","city":"Columbus","state":"IN","zip":"47201","distance_meters":6035,"driver_fee_cents":750,"hoc_fee_cents":100}');
 return (select id from public.mi_tierra_orders where request_id=r);end;$$;
create function test.v(p text) returns text language sql stable as $$select current_setting('test.hp.'||p)$$;
create function test.who(p_n integer) returns uuid language sql immutable as $$select ('00000000-0000-4000-8000-00000000000'||p_n)::uuid$$;

set local role service_role;
select test.expect_error($q$select public.hoc_pay_customer(test.who(8))$q$,'sandbox gate is off by default');
select test.expect_error($q$update mt_private.hoc_pay_gate set sandbox_enabled=true$q$,'server key cannot open the gate');
select test.expect_error($q$select * from mt_private.hoc_pay_attempts$q$,'server key has no direct table access');
reset role;
update mt_private.hoc_pay_gate set sandbox_enabled=true;
select test.assert_true((select count(*)=13 and bool_and(relrowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='mt_private' and relkind='r' and relname like 'hoc\_pay\_%'),'row security on every payment table');
select test.assert_true(not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname like 'hoc\_pay\_%' and (has_function_privilege('anon',p.oid,'execute') or (has_function_privilege('authenticated',p.oid,'execute') and p.proname not in ('hoc_pay_release_hold','hoc_pay_settle','hoc_pay_balances','hoc_pay_my_cards','hoc_pay_shops','hoc_pay_is_customer','hoc_pay_my_profile','hoc_pay_my_orders','hoc_pay_save_profile','hoc_pay_save_address','hoc_pay_remove_address')))),'browsers can reach only the signed in functions');
select test.assert_true(not exists(select 1 from information_schema.columns where table_schema='mt_private' and table_name like 'hoc\_pay\_%' and column_name ~ '(secret|cvc|pan|card_number|token)'),'no column for card numbers or secrets');

set local role service_role;
-- Merchant binding
select test.expect_error($q$select public.hoc_pay_bind_merchant(test.who(2),'mi-tierra','acct_platform1','acct_mitierra1')$q$,'another merchant cannot bind the account');
select public.hoc_pay_bind_merchant(test.who(1),'mi-tierra','acct_platform1','acct_mitierra1');
select public.hoc_pay_bind_merchant(test.who(1),'mi-tierra','acct_platform1','acct_mitierra1');
select test.expect_error($q$select public.hoc_pay_bind_merchant(test.who(1),'mi-tierra','acct_platform1','acct_changed1')$q$,'silent account swap denied');
select test.expect_error($q$select public.hoc_pay_bind_merchant(test.who(2),'cookie-paradise','acct_platform1','acct_mitierra1')$q$,'one account cannot serve two merchants');
select test.expect_error($q$select public.hoc_pay_bind_merchant(test.who(2),'cookie-paradise','acct_platform1','acct_platform1')$q$,'platform account cannot be a merchant');
select public.hoc_pay_bind_merchant(test.who(2),'cookie-paradise','acct_platform1','acct_cookie11');
-- Customers and consent
select test.expect_error($q$select public.hoc_pay_customer(test.who(6))$q$,'unconfirmed email cannot be a customer');
select test.assert_true(public.hoc_pay_customer(test.who(8),'cus_buyer001')->>'customer'='cus_buyer001','customer stored');
select test.assert_true(public.hoc_pay_customer(test.who(8),'cus_racing01')->>'customer'='cus_buyer001','racing customer creation keeps the first');
select public.hoc_pay_customer(test.who(9),'cus_buyer002');
select test.expect_error($q$select public.hoc_pay_start_consent(test.who(8),'50000000-0000-4000-8000-000000000001','old-terms')$q$,'unknown terms version denied');
create function pg_temp.card(p_user uuid,p_id uuid,p_tag text,p_customer text) returns void language plpgsql as $$begin
 perform public.hoc_pay_start_consent(p_user,p_id,'sandbox-1');perform public.hoc_pay_attach_setup(p_user,p_id,'seti_'||p_tag);
 perform public.hoc_pay_activate_consent(p_user,p_id,'seti_'||p_tag,p_customer,'pm_'||p_tag,'visa','4242',12,2099);end;$$;
select public.hoc_pay_start_consent(test.who(8),'50000000-0000-4000-8000-000000000001','sandbox-1');
select test.expect_error($q$select public.hoc_pay_start_consent(test.who(9),'50000000-0000-4000-8000-000000000001','sandbox-1')$q$,'consent id cannot be taken by another customer');
select test.expect_error($q$select public.hoc_pay_activate_consent(test.who(8),'50000000-0000-4000-8000-000000000001','seti_never01','cus_buyer001','pm_card0001','visa','4242',12,2099)$q$,'card cannot activate without its recorded setup');
select public.hoc_pay_attach_setup(test.who(8),'50000000-0000-4000-8000-000000000001','seti_card0001');
select test.expect_error($q$select public.hoc_pay_activate_consent(test.who(8),'50000000-0000-4000-8000-000000000001','seti_card0001','cus_buyer002','pm_card0001','visa','4242',12,2099)$q$,'card on another provider customer denied');
-- Order ownership and quote
select set_config('test.hp.a',test.place('01')::text,true),set_config('test.hp.b',test.place('02')::text,true),set_config('test.hp.c',test.place('03')::text,true),set_config('test.hp.d',test.place('04')::text,true),set_config('test.hp.e',test.place('05')::text,true),set_config('test.hp.f',test.place('06')::text,true),set_config('test.hp.g',test.place('07')::text,true);
select test.assert_true((public.hoc_pay_quote(test.who(8),test.v('a')::uuid,210))@>'{"total_cents":4060,"fee_cents":850}','exact cents quote');
select test.expect_error($q$select public.hoc_pay_quote(test.who(8),test.v('a')::uuid,0)$q$,'quote tax cannot change');
select test.expect_error($q$select public.hoc_pay_quote(test.who(9),test.v('a')::uuid,210)$q$,'another customer cannot take the order');
select test.expect_error($q$select public.hoc_pay_claim(test.who(8),test.v('a')::uuid,'50000000-0000-4000-8000-000000000001')$q$,'pending consent cannot pay');
select public.hoc_pay_activate_consent(test.who(8),'50000000-0000-4000-8000-000000000001','seti_card0001','cus_buyer001','pm_card0001','visa','4242',12,2099);
select public.hoc_pay_activate_consent(test.who(8),'50000000-0000-4000-8000-000000000001','seti_card0001','cus_buyer001','pm_card0001','visa','4242',12,2099);
select pg_temp.card(test.who(9),'50000000-0000-4000-8000-000000000002','other00001','cus_buyer002');
select pg_temp.card(test.who(8),'50000000-0000-4000-8000-000000000003','card0003','cus_buyer001');
select test.expect_error($q$select public.hoc_pay_claim(test.who(8),test.v('a')::uuid,'50000000-0000-4000-8000-000000000002')$q$,'another customer card denied');
select test.expect_error($q$select public.hoc_pay_claim(test.who(9),test.v('a')::uuid,'50000000-0000-4000-8000-000000000002')$q$,'another customer order denied');
-- Attempt lifecycle
select set_config('test.hp.at',public.hoc_pay_claim(test.who(8),test.v('a')::uuid,'50000000-0000-4000-8000-000000000001')->>'attempt_id',true);
select test.assert_true(public.hoc_pay_claim(test.who(8),test.v('a')::uuid,'50000000-0000-4000-8000-000000000001')->>'attempt_id'=test.v('at'),'repeat claim returns the same attempt');
select test.expect_error($q$select public.hoc_pay_claim(test.who(8),test.v('a')::uuid,'50000000-0000-4000-8000-000000000003')$q$,'second card cannot open a second attempt');
select test.expect_error($q$select public.hoc_pay_attach(test.v('at')::uuid,'acct_mitierra1','pm_clone001','pi_first001')$q$,'intent cannot be stored before the attempt is durable');
select test.expect_error($q$select public.hoc_pay_begin(test.who(9),test.v('at')::uuid)$q$,'another customer cannot begin the payment');
select test.assert_true(public.hoc_pay_begin(test.who(8),test.v('at')::uuid)@>'{"action":"create","state":"provider_pending","method":"pm_card0001"}','begin is recorded before the provider call');
select test.expect_error($q$select public.hoc_pay_attach(test.v('at')::uuid,'acct_cookie11','pm_clone001','pi_first001')$q$,'intent on the wrong merchant account denied');
select public.hoc_pay_attach(test.v('at')::uuid,'acct_mitierra1','pm_clone001','pi_first001');
select public.hoc_pay_attach(test.v('at')::uuid,'acct_mitierra1','pm_clone001','pi_first001');
select test.expect_error($q$select public.hoc_pay_attach(test.v('at')::uuid,'acct_mitierra1','pm_clone001','pi_second01')$q$,'second intent for one attempt denied');
select test.assert_true(public.hoc_pay_begin(test.who(8),test.v('at')::uuid)->>'action'='resume','retry resumes the stored intent');
-- Receipt
select test.expect_error($q$select public.hoc_pay_receipt(test.v('at')::uuid,'acct_mitierra1','pi_lookalike1','ch_first001',4060,850)$q$,'lookalike intent denied even with matching metadata');
select test.expect_error($q$select public.hoc_pay_receipt(test.v('at')::uuid,'acct_cookie11','pi_first001','ch_first001',4060,850)$q$,'receipt from another account denied');
select test.expect_error($q$select public.hoc_pay_receipt(test.v('at')::uuid,'acct_mitierra1','pi_first001','ch_first001',4059,850)$q$,'short payment denied');
select test.expect_error($q$select public.hoc_pay_receipt(test.v('at')::uuid,'acct_mitierra1','pi_first001','ch_first001',4060,849)$q$,'wrong collected fee denied');
select test.expect_error($q$select public.hoc_pay_receipt(test.v('at')::uuid,'acct_mitierra1','pi_first001',null,4060,850)$q$,'missing charge denied');
select test.assert_true((public.hoc_pay_receipt(test.v('at')::uuid,'acct_mitierra1','pi_first001','ch_first001',4060,850)->>'confirmed')::boolean,'exact receipt confirms the delivery');
select test.assert_true((public.hoc_pay_receipt(test.v('at')::uuid,'acct_mitierra1','pi_first001','ch_first001',4060,850)->>'confirmed')::boolean,'repeated receipt is harmless');
select test.expect_error($q$select public.hoc_pay_receipt(test.v('at')::uuid,'acct_mitierra1','pi_first001','ch_other001',4060,850)$q$,'repeated receipt cannot swap the charge');
select test.expect_error($q$select public.hoc_pay_claim(test.who(8),test.v('a')::uuid,'50000000-0000-4000-8000-000000000001')$q$,'paid order cannot be charged again');
-- Event inbox
select test.assert_true(public.hoc_pay_receive_event('acct_mitierra1','evt_paid0001','payment_intent.succeeded','pi_first001',repeat('a',64))='new','first event accepted');
select test.assert_true(public.hoc_pay_receive_event('acct_mitierra1','evt_paid0001','payment_intent.succeeded','pi_first001',repeat('a',64))='retry','unfinished event can be retried');
select public.hoc_pay_finish_event('acct_mitierra1','evt_paid0001','applied');
select test.assert_true(public.hoc_pay_receive_event('acct_mitierra1','evt_paid0001','payment_intent.succeeded','pi_first001',repeat('a',64))='duplicate','finished event replay detected');
select test.expect_error($q$select public.hoc_pay_receive_event('acct_mitierra1','evt_paid0001','payment_intent.succeeded','pi_second01',repeat('b',64))$q$,'event id cannot be reused for another payment');
select test.expect_error($q$select public.hoc_pay_receive_event('acct_stranger1','evt_paid0002','payment_intent.succeeded','pi_first001',repeat('a',64))$q$,'event from an unknown account denied');
reset role;
select test.assert_true((select payment_confirmed_by is null and payment_attempt_id=test.v('at')::uuid and payment_provider='stripe' from public.mi_tierra_deliveries where order_id=test.v('a')::uuid),'automated receipt never claims a staff member');
select test.assert_true((select count(*)=1 from mt_private.hoc_pay_journals where source_key='fee:'||test.v('at')),'fee collected once');
select test.expect_error($q$update public.mi_tierra_deliveries set payment_confirmed_by=test.who(1) where order_id=test.v('a')::uuid$q$,'staff and processor provenance cannot mix');
select test.expect_error($q$update mt_private.hoc_pay_quotes set tax_cents=0$q$,'quotes are immutable');
select test.expect_error($q$update mt_private.hoc_pay_attempts set total_cents=1$q$,'attempt amounts are immutable');
select test.expect_error($q$update mt_private.hoc_pay_attempts set state='created' where id=test.v('at')::uuid$q$,'succeeded cannot move backward');
select test.expect_error($q$delete from mt_private.hoc_pay_entries$q$,'ledger cannot be deleted');
select test.expect_error($q$select mt_private.hoc_pay_post('bad','mi-tierra',null,'fee_collected','{"processor_balance":2,"deferred_delivery":-1}')$q$,'unbalanced ledger entry denied');

-- Ambiguous timeout: 23 hours with no stored intent parks the attempt.
set local role service_role;
select public.hoc_pay_quote(test.who(8),test.v('b')::uuid,0);
select set_config('test.hp.bt',public.hoc_pay_claim(test.who(8),test.v('b')::uuid,'50000000-0000-4000-8000-000000000001')->>'attempt_id',true);
select public.hoc_pay_begin(test.who(8),test.v('bt')::uuid);
reset role;
alter table mt_private.hoc_pay_attempts disable trigger hoc_pay_attempt_guard;
update mt_private.hoc_pay_attempts set started_at=now()-interval '23 hours' where id=test.v('bt')::uuid;
alter table mt_private.hoc_pay_attempts enable trigger hoc_pay_attempt_guard;
set local role service_role;
select test.assert_true(public.hoc_pay_begin(test.who(8),test.v('bt')::uuid)->>'action'='review','old ambiguous attempt is parked, not retried');
select test.assert_true(public.hoc_pay_begin(test.who(8),test.v('bt')::uuid)->>'action'='review','parked attempt stays parked');
select test.expect_error($q$select public.hoc_pay_claim(test.who(8),test.v('b')::uuid,'50000000-0000-4000-8000-000000000001')$q$,'parked attempt blocks a new charge');
select test.expect_error($q$select public.hoc_pay_resolve_absent(test.v('bt')::uuid,'acct_mitierra1')$q$,'parked attempt cannot close inside 24 hours');
reset role;
alter table mt_private.hoc_pay_attempts disable trigger hoc_pay_attempt_guard;
update mt_private.hoc_pay_attempts set started_at=now()-interval '25 hours' where id=test.v('bt')::uuid;
alter table mt_private.hoc_pay_attempts enable trigger hoc_pay_attempt_guard;
set local role service_role;
select test.assert_true(public.hoc_pay_resolve_absent(test.v('bt')::uuid,'acct_mitierra1')->>'state'='canceled','reconciled absent attempt closes');
select test.assert_true(public.hoc_pay_claim(test.who(8),test.v('b')::uuid,'50000000-0000-4000-8000-000000000001')->>'attempt_id'<>test.v('bt'),'then a fresh attempt is allowed');

-- Revoking a card stops the open payment; a late success is held for refund.
select set_config('test.hp.bt',public.hoc_pay_claim(test.who(8),test.v('b')::uuid,'50000000-0000-4000-8000-000000000001')->>'attempt_id',true);
select public.hoc_pay_begin(test.who(8),test.v('bt')::uuid);
select public.hoc_pay_attach(test.v('bt')::uuid,'acct_mitierra1','pm_clone002','pi_revoke01');
select test.expect_error($q$select public.hoc_pay_revoke_consent(test.who(9),'50000000-0000-4000-8000-000000000001')$q$,'another customer cannot remove the card');
select test.assert_true(public.hoc_pay_revoke_consent(test.who(8),'50000000-0000-4000-8000-000000000001')->'cancel'->0->>'intent'='pi_revoke01','revoking lists intents to cancel');
select test.expect_error($q$select public.hoc_pay_begin(test.who(8),test.v('bt')::uuid)$q$,'revoked card cannot resume');
select test.assert_true(not (public.hoc_pay_receipt(test.v('bt')::uuid,'acct_mitierra1','pi_revoke01','ch_revoke01',3850,850)->>'confirmed')::boolean,'payment after revocation does not release the order');
select test.assert_true(public.hoc_pay_find('acct_mitierra1','pi_revoke01')->>'hold'='refund_due','payment after revocation is held for refund');
select test.expect_error($q$select public.hoc_pay_activate_consent(test.who(8),'50000000-0000-4000-8000-000000000001','seti_card0001','cus_buyer001','pm_card0001','visa','4242',12,2099)$q$,'revoked card cannot come back');
-- Expired card
select public.hoc_pay_start_consent(test.who(8),'50000000-0000-4000-8000-000000000004','sandbox-1');
select public.hoc_pay_attach_setup(test.who(8),'50000000-0000-4000-8000-000000000004','seti_expired1');
select public.hoc_pay_activate_consent(test.who(8),'50000000-0000-4000-8000-000000000004','seti_expired1','cus_buyer001','pm_expired1','visa','0002',1,2024);
select public.hoc_pay_quote(test.who(8),test.v('c')::uuid,0);
select test.expect_error($q$select public.hoc_pay_claim(test.who(8),test.v('c')::uuid,'50000000-0000-4000-8000-000000000004')$q$,'expired card denied');
-- Decline: provider cancel is required before another card is tried.
select set_config('test.hp.ct',public.hoc_pay_claim(test.who(8),test.v('c')::uuid,'50000000-0000-4000-8000-000000000003')->>'attempt_id',true);
select public.hoc_pay_begin(test.who(8),test.v('ct')::uuid);
select public.hoc_pay_attach(test.v('ct')::uuid,'acct_mitierra1','pm_clone003','pi_decline1');
select public.hoc_pay_request_cancel(test.who(8),test.v('ct')::uuid);
select test.expect_error($q$select public.hoc_pay_claim(test.who(8),test.v('c')::uuid,'50000000-0000-4000-8000-000000000003')$q$,'no new attempt until the provider cancels the old one');
select test.expect_error($q$select public.hoc_pay_canceled(test.v('ct')::uuid,'acct_mitierra1','pi_another1')$q$,'cancel of a different intent denied');
select public.hoc_pay_canceled(test.v('ct')::uuid,'acct_mitierra1','pi_decline1');
select set_config('test.hp.ct',public.hoc_pay_claim(test.who(8),test.v('c')::uuid,'50000000-0000-4000-8000-000000000003')->>'attempt_id',true);
select public.hoc_pay_begin(test.who(8),test.v('ct')::uuid);
select public.hoc_pay_attach(test.v('ct')::uuid,'acct_mitierra1','pm_clone004','pi_retry001');
select public.hoc_pay_receipt(test.v('ct')::uuid,'acct_mitierra1','pi_retry001','ch_retry001',3850,850);
reset role;

-- Dispatch, holds, refunds
create function pg_temp.act(p_sub integer,p_order text,p_to text,p_attempt integer,p_confirm boolean default false) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claim.sub',test.who(p_sub)::text,true);perform public.mt_delivery_action(p_order::uuid,p_to,p_attempt,null,p_confirm);end;$$;
set local role authenticated;
select set_config('request.jwt.claim.sub',test.who(4)::text,true);
select public.mt_driver_set_available(true);
select pg_temp.act(1,test.v('a'),'accepted',0);
select pg_temp.act(1,test.v('b'),'accepted',0);
select pg_temp.act(1,test.v('c'),'accepted',0);
select test.expect_error($q$select pg_temp.act(1,test.v('b'),'ready',0)$q$,'held payment never opens the dispatch gate');
reset role;set local role service_role;
select test.assert_true(public.hoc_pay_sync(test.v('ct')::uuid,'acct_mitierra1','pi_retry001',now(),500,0,'none')->>'hold'='partial_refund','partial refund holds the order');
select test.assert_true(public.hoc_pay_sync(test.v('ct')::uuid,'acct_mitierra1','pi_retry001',now()-interval '1 minute',0,0,'none')->>'hold'='partial_refund','older provider record cannot clear a hold');
select test.expect_error($q$select public.hoc_pay_sync(test.v('ct')::uuid,'acct_cookie11','pi_retry001',now(),0,0,'none')$q$,'refund from another account denied');
reset role;set local role authenticated;
select test.expect_error($q$select pg_temp.act(1,test.v('c'),'ready',0)$q$,'partial refund stops dispatch');
select set_config('request.jwt.claim.sub',test.who(2)::text,true);
select test.expect_error($q$select public.hoc_pay_release_hold(test.v('c')::uuid)$q$,'another merchant cannot release the hold');
select set_config('request.jwt.claim.sub',test.who(1)::text,true);
select public.hoc_pay_release_hold(test.v('c')::uuid);
select pg_temp.act(1,test.v('c'),'ready',0);
reset role;set local role service_role;
select test.assert_true(public.hoc_pay_sync(test.v('ct')::uuid,'acct_mitierra1','pi_retry001',now()+interval '1 second',500,0,'open')->>'hold'='dispute','dispute holds the order');
reset role;set local role authenticated;
select test.expect_error($q$select pg_temp.act(1,test.v('c'),'assigned',0)$q$,'dispute stops driver assignment');
select set_config('request.jwt.claim.sub',test.who(1)::text,true);
select test.expect_error($q$select public.hoc_pay_release_hold(test.v('c')::uuid)$q$,'open dispute cannot be released');
reset role;set local role service_role;
select public.hoc_pay_sync(test.v('ct')::uuid,'acct_mitierra1','pi_retry001',now()+interval '2 seconds',3850,850,'won');
select test.assert_true(public.hoc_pay_find('acct_mitierra1','pi_retry001')->>'hold'='refunded','full refund holds the order');
select test.assert_true(public.hoc_pay_sync(test.v('ct')::uuid,'acct_mitierra1','pi_retry001',now()+interval '3 seconds',0,0,'won')->>'hold'='refund_due','failed refund still owes the customer');
reset role;

-- A held order that was already offered can still go back to the counter.
alter table public.mi_tierra_deliveries disable trigger user;
update public.mi_tierra_deliveries set status='assigned' where order_id=test.v('c')::uuid;
alter table public.mi_tierra_deliveries enable trigger user;
update public.mi_tierra_deliveries set status='ready' where order_id=test.v('c')::uuid;
select test.assert_true((select status='ready' from public.mi_tierra_deliveries where order_id=test.v('c')::uuid),'held order can return to the counter');
select test.expect_error($q$update public.mi_tierra_deliveries set status='picked_up' where order_id=test.v('c')::uuid$q$,'held order cannot be collected');

-- Automatic collection: delivered once, driver and HOC split, nothing for the weekly bill.
set local role authenticated;
select pg_temp.act(1,test.v('a'),'ready',0);
select pg_temp.act(1,test.v('a'),'assigned',0);
select set_config('request.jwt.claim.sub',test.who(4)::text,true);
select public.mt_driver_offer(test.v('a')::uuid,1,true);
select pg_temp.act(4,test.v('a'),'picked_up',1);
reset role;set local role service_role;
select public.hoc_pay_sync(test.v('at')::uuid,'acct_mitierra1','pi_first001',now(),100,50,'none');
reset role;set local role authenticated;
select pg_temp.act(4,test.v('a'),'handed_off',1,true);
reset role;
create function pg_temp.bal(p_merchant text,p_account text) returns integer language sql as $$select coalesce(sum(e.cents),0)::integer from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where j.merchant_id=p_merchant and e.account=p_account$$;
select test.assert_true((select jsonb_object_agg(account,cents)='{"deferred_delivery":800,"fee_refund_cost":50,"driver_payable":-750,"hoc_fee_revenue":-100}' from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where j.source_key='delivered:'||test.v('a')),'driver is paid in full and a fee refund is HOC cost');
select test.assert_true(pg_temp.bal('mi-tierra','merchant_receivable')=0,'automatic fee is never billed weekly');
set local role service_role;
select public.hoc_pay_sync(test.v('at')::uuid,'acct_mitierra1','pi_first001',now()+interval '1 second',200,150,'none');
reset role;
select test.assert_true(pg_temp.bal('mi-tierra','hoc_fee_revenue')=-100 and (select sum(cents)=100 from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where j.kind='fee_refund' and j.order_id=test.v('a')::uuid and account='fee_refund_cost'),'later fee refund does not rewrite revenue');

-- Manual register payment still works and becomes a weekly balance.
set local role authenticated;
select set_config('request.jwt.claim.sub',test.who(1)::text,true);
select public.hoc_payment_action(test.v('d')::uuid,'confirm','square','MANUAL-1',3850,850);
select test.expect_error($q$select public.hoc_payment_action(test.v('e')::uuid,'confirm','stripe','pi_first001',3850,850)$q$,'staff cannot reuse a processor receipt');
select pg_temp.act(1,test.v('d'),'accepted',0);
select pg_temp.act(1,test.v('d'),'ready',0);
select pg_temp.act(1,test.v('d'),'assigned',0);
select set_config('request.jwt.claim.sub',test.who(4)::text,true);
select public.mt_driver_offer(test.v('d')::uuid,1,true);
select pg_temp.act(4,test.v('d'),'picked_up',1);
select pg_temp.act(4,test.v('d'),'handed_off',1,true);
select test.expect_error($q$select public.hoc_pay_balances()$q$,'driver cannot read balances');
select set_config('request.jwt.claim.sub',test.who(7)::text,true);
select test.assert_true((public.hoc_pay_balances()->'mi-tierra'->>'merchant_receivable')::integer=850,'manual order owes the weekly fee');
select test.expect_error($q$select public.hoc_pay_settle('mi-tierra',851,'WEEK-1')$q$,'settlement above the balance denied');
select public.hoc_pay_settle('mi-tierra',500,'WEEK-1');
select test.assert_true((public.hoc_pay_settle('mi-tierra',500,'WEEK-1')->>'due_cents')::integer=350,'repeated settlement counts once');
select test.expect_error($q$select public.hoc_pay_settle('mi-tierra',300,'WEEK-1')$q$,'settlement reference cannot change amount');
reset role;

-- Manual confirmation beats an open card attempt; the late card payment is held.
set local role service_role;
select public.hoc_pay_quote(test.who(8),test.v('e')::uuid,0);
select set_config('test.hp.et',public.hoc_pay_claim(test.who(8),test.v('e')::uuid,'50000000-0000-4000-8000-000000000003')->>'attempt_id',true);
select public.hoc_pay_begin(test.who(8),test.v('et')::uuid);
select public.hoc_pay_attach(test.v('et')::uuid,'acct_mitierra1','pm_clone005','pi_double01');
reset role;set local role authenticated;
select set_config('request.jwt.claim.sub',test.who(1)::text,true);
select public.hoc_payment_action(test.v('e')::uuid,'confirm','square','MANUAL-2',3850,850);
reset role;set local role service_role;
select test.expect_error($q$select public.hoc_pay_begin(test.who(8),test.v('et')::uuid)$q$,'card payment cannot resume after a register payment');
select test.assert_true(not (public.hoc_pay_receipt(test.v('et')::uuid,'acct_mitierra1','pi_double01','ch_double01',3850,850)->>'confirmed')::boolean,'double payment is held for refund');
-- Cancellation
select public.hoc_pay_quote(test.who(8),test.v('f')::uuid,0);
select set_config('test.hp.ft',public.hoc_pay_claim(test.who(8),test.v('f')::uuid,'50000000-0000-4000-8000-000000000003')->>'attempt_id',true);
select public.hoc_pay_begin(test.who(8),test.v('ft')::uuid);
select public.hoc_pay_attach(test.v('ft')::uuid,'acct_mitierra1','pm_clone006','pi_cancel01');
reset role;set local role authenticated;
select pg_temp.act(1,test.v('f'),'cancelled',0,true);
reset role;set local role service_role;
select test.assert_true((public.hoc_pay_find('acct_mitierra1','pi_cancel01')->>'cancel_requested')::boolean,'cancelled order cancels the open payment');
select test.assert_true(not (public.hoc_pay_receipt(test.v('ft')::uuid,'acct_mitierra1','pi_cancel01','ch_cancel01',3850,850)->>'confirmed')::boolean,'payment for a cancelled order is held');
-- Disconnected merchant
select public.hoc_pay_quote(test.who(8),test.v('g')::uuid,0);
select set_config('test.hp.gt',public.hoc_pay_claim(test.who(8),test.v('g')::uuid,'50000000-0000-4000-8000-000000000003')->>'attempt_id',true);
select public.hoc_pay_unbind_account('acct_mitierra1');
select test.expect_error($q$select public.hoc_pay_begin(test.who(8),test.v('gt')::uuid)$q$,'disconnected merchant cannot be charged');
-- Reconnecting: same merchant and account only, by its own staff, and never quietly
select test.expect_error($q$select public.hoc_pay_bind_merchant(test.who(2),'cookie-paradise','acct_platform1','acct_mitierra1')$q$,'a released account cannot move to another merchant');
select test.expect_error($q$select public.hoc_pay_bind_merchant(test.who(2),'mi-tierra','acct_platform1','acct_mitierra1')$q$,'other staff cannot reconnect the merchant');
select test.assert_true(public.hoc_pay_bind_merchant(test.who(1),'mi-tierra','acct_platform1','acct_mitierra1')->>'binding_id'=public.hoc_pay_bind_merchant(test.who(1),'mi-tierra','acct_platform1','acct_mitierra1')->>'binding_id','reconnecting twice makes one connection');
select test.expect_error($q$select public.hoc_pay_begin(test.who(8),test.v('gt')::uuid)$q$,'a payment opened before the disconnect stays closed');
select test.assert_true(public.hoc_pay_find('acct_mitierra1','pi_cancel01') is not null,'earlier payments can still be found and refunded');
reset role;
select test.assert_true((select count(*)=2 and count(*) filter(where revoked_at is null)=1 from mt_private.hoc_pay_accounts where account_ref='acct_mitierra1'),'history kept: one old connection, one new');
set local role service_role;
select public.hoc_pay_unbind_account('acct_mitierra1');
reset role;
-- Price rule v2 beside v1
select test.assert_true((select array_agg(mt_private.hoc_driver_fee_v2(m) order by m)=array[600,600,600,1050,1500,2000,2000] from unnest(array[0,3218,3219,7644,12070,12071,16093]) m),'price at every boundary');
select test.assert_true(mt_private.hoc_driver_fee_v2(16094) is null and mt_private.hoc_driver_fee_v2(-1) is null and mt_private.hoc_driver_fee_v2(null) is null,'no price outside the area');
select test.assert_true((select bool_and(price_version='v1') from public.mi_tierra_deliveries),'existing deliveries keep the old price rule');
select test.expect_error($q$update public.mi_tierra_deliveries set price_version='v2' where order_id=test.v('a')::uuid$q$,'old price cannot be relabeled');
select test.expect_error($q$update public.mi_tierra_deliveries set price_version='v3' where order_id=test.v('a')::uuid$q$,'unknown price rule denied');
select test.expect_error($q$update mt_private.hoc_pay_gate set scheduled_enabled=true$q$,'scheduled tier cannot be opened yet');
select test.assert_true((select array_agg(coalesce(mt_private.hoc_scheduled_problem(s,p::timestamptz,n::timestamptz),'ok') order by k)=array['minimum','notice','ok','ok','peak','peak','ok','peak','invalid'] from (values
 (1,4999,'2027-01-05 15:00-05','2027-01-05 10:00-05'),(2,5000,'2027-01-05 11:59:59-05','2027-01-05 10:00-05'),(3,5000,'2027-01-05 10:00-05','2027-01-05 08:00-05'),(4,5000,'2027-01-05 11:29:59-05','2027-01-05 08:00-05'),
 (5,5000,'2027-01-05 11:30-05','2027-01-05 08:00-05'),(6,5000,'2027-01-05 12:59:59-05','2027-01-05 08:00-05'),(7,5000,'2027-01-05 13:00-05','2027-01-05 08:00-05'),(8,5000,'2027-07-05 16:00+00','2027-07-05 08:00+00'),(9,null,'2027-01-05 13:00-05','2027-01-05 08:00-05')) x(k,s,p,n)),'scheduled rules: minimum, notice, lunch peak in local time');
select test.assert_true(mt_private.hoc_scheduled_confirmed('2027-01-05 15:00-05','2027-01-05 14:00-05') and not mt_private.hoc_scheduled_confirmed('2027-01-05 15:00-05','2027-01-05 14:00:01-05') and not mt_private.hoc_scheduled_confirmed('2027-01-05 15:00-05',null),'merchant must confirm an hour ahead');

do $$declare i uuid;begin
 insert into public.mi_tierra_orders(request_id,merchant_id,customer_name,customer_phone,pickup_time,order_items,subtotal_cents,created_at) values(gen_random_uuid(),'mi-tierra','Sample guest','+18125550166',now()+interval '6 hours','[{"id":"test","name":"Sample food","qty":1}]',5000,now()) returning id into i;
 insert into public.mi_tierra_deliveries(order_id,address,city,state,zip,distance_meters,driver_fee_cents,hoc_fee_cents,price_version,events) values(i,'12 Fictional Street','Columbus','IN','47201',13000,2000,100,'v2','[]');
 insert into mt_private.hoc_pay_quotes(order_id,user_id,merchant_id,food_cents,tax_cents,driver_fee_cents,hoc_fee_cents,tip_cents) values(i,test.who(8),'mi-tierra',5000,0,2000,100,0);
 perform mt_private.hoc_pay_claim(test.who(8),i,'50000000-0000-4000-8000-000000000001');raise exception 'FAIL scheduled order was charged';
exception when others then if sqlerrm not like 'Scheduled delivery%' then raise;end if;raise notice 'PASS denied: scheduled order cannot be charged (%)',sqlerrm;end$$;

-- Signed in views
select set_config('test.hp.n',(select count(*) from mt_private.hoc_pay_quotes where user_id=test.who(8))::text,true);
set local role authenticated;
select set_config('request.jwt.claim.sub',test.who(6)::text,true);
select test.assert_true(not public.hoc_pay_is_customer(),'unconfirmed email is not a customer');
select test.expect_error($q$select public.hoc_pay_my_orders()$q$,'unconfirmed email sees no orders');
select set_config('request.jwt.claim.sub',test.who(9)::text,true);
select public.hoc_pay_save_profile(' Other Buyer ','+18125550199');
select public.hoc_pay_save_address('90000000-0000-4000-8000-000000000001','Home','12 Fictional Street','Columbus','47201','Side door');
select test.assert_true(public.hoc_pay_my_orders()='[]'::jsonb,'customer sees no order of another customer');
select set_config('request.jwt.claim.sub',test.who(8)::text,true);
select test.assert_true(public.hoc_pay_my_profile()->'addresses'='[]'::jsonb and public.hoc_pay_my_profile()->>'name' is null,'customer sees no profile of another customer');
select test.expect_error($q$select public.hoc_pay_save_address('90000000-0000-4000-8000-000000000001','Mine','1 Changed Street','Columbus','47201')$q$,'another customer address cannot be edited');
select test.assert_true(not public.hoc_pay_remove_address('90000000-0000-4000-8000-000000000001'),'another customer address cannot be removed');
select test.expect_error($q$select public.hoc_pay_save_profile('B','5550199')$q$,'invalid profile denied');
select public.hoc_pay_save_address(gen_random_uuid(),'Place '||n,'1 Fictional Street','Columbus','47201') from generate_series(1,10) n;
select test.expect_error($q$select public.hoc_pay_save_address(gen_random_uuid(),'Extra','1 Fictional Street','Columbus','47201')$q$,'address limit');
select test.assert_true((select bool_and(o->>'merchant' is not null) and count(*)=test.v('n')::int and count(*)>1 from jsonb_array_elements(public.hoc_pay_my_orders()) o) and public.hoc_pay_my_orders()::text !~ '(pi_|pm_|ch_|acct_|cus_)','customer reviews own named orders without provider references');
select test.assert_true(jsonb_array_length(public.hoc_pay_my_cards())=2 and public.hoc_pay_my_cards()::text !~ '(pm_|cus_|seti_)','customer sees card labels only');
select set_config('request.jwt.claim.sub',test.who(9)::text,true);
select test.assert_true(jsonb_array_length(public.hoc_pay_my_cards())=1,'customer sees only their own cards');
select test.expect_error($q$select public.hoc_pay_receipt(test.v('gt')::uuid,'acct_mitierra1','pi_x','ch_x',1,1)$q$,'customer cannot post a receipt');
select test.expect_error($q$select public.hoc_pay_claim(test.who(8),test.v('g')::uuid,'50000000-0000-4000-8000-000000000003')$q$,'customer cannot call server functions');
reset role;
select test.assert_true((select bool_and(s=0) from (select sum(cents) s from mt_private.hoc_pay_entries group by journal_id) x),'every ledger entry balances');
rollback;
select test.assert_true((select not sandbox_enabled from mt_private.hoc_pay_gate),'gate is off after the proof');
