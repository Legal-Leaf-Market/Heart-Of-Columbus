\set ON_ERROR_STOP on
begin;
select test.assert_true((select bool_and(price_version='v1') from mt_private.hoc_merchants),'tablet price: every merchant starts on the old rule');
select test.expect_error($q$update mt_private.hoc_merchants set price_version='v3'$q$,'tablet price: unknown rule denied');
insert into auth.users values('00000000-0000-4000-8000-0000000000c1','cookie-v2@example.test',now()),('00000000-0000-4000-8000-0000000000c2','apna-v2@example.test',now());
insert into mt_private.hoc_merchant_staff values('cookie-paradise','00000000-0000-4000-8000-0000000000c1'),('apna-kitchen','00000000-0000-4000-8000-0000000000c2');
update mt_private.hoc_merchants set pickup_address='Synthetic pickup '||slug,intake_enabled=true where slug in ('cookie-paradise','apna-kitchen');
create function pg_temp.ask(p_merchant text,p_ref text,p_meters integer,p_fee integer,p_version text) returns uuid language sql as $$
 select (public.hoc_external_request(p_merchant,case p_merchant when 'cookie-paradise' then '00000000-0000-4000-8000-0000000000c1' else '00000000-0000-4000-8000-0000000000c2' end::uuid,
  jsonb_build_object('external_ref',p_ref,'request_id',(substr(md5(p_ref),1,8)||'-0000-4000-8000-000000000000'),'customer_name','Sample guest','customer_phone','+18125550190','pickup_time',now(),'subtotal_cents',3000),
  jsonb_strip_nulls(jsonb_build_object('address','12 Fictional Street','city','Columbus','zip','47201','distance_meters',p_meters,'driver_fee_cents',p_fee,'hoc_fee_cents',100,'price_version',p_version,'pickup_address','Synthetic pickup '||p_merchant)))->>'id')::uuid;
$$;
select test.expect_error($q$select pg_temp.ask('cookie-paradise','V2-EARLY',7644,1050,'v2')$q$,'tablet price: v2 refused while the merchant is on v1');
select set_config('test.v1',pg_temp.ask('apna-kitchen','V1-APNA',6035,750,null)::text,true);
select test.assert_true((select price_version='v1' and driver_fee_cents=750 from public.mi_tierra_deliveries where order_id=current_setting('test.v1')::uuid),'tablet price: a merchant on v1 is unchanged');
update mt_private.hoc_merchants set price_version='v2' where slug='cookie-paradise';
select test.expect_error($q$select pg_temp.ask('cookie-paradise','V2-OLD',6035,750,null)$q$,'tablet price: old rule refused once the merchant is on v2');
select test.expect_error($q$select pg_temp.ask('cookie-paradise','V2-CENT',7644,1051,'v2')$q$,'tablet price: a fee off by one cent is refused');
select test.expect_error($q$select pg_temp.ask('cookie-paradise','V2-FAR',12071,2000,'v2')$q$,'tablet price: scheduled tier stays closed');
select test.expect_error($q$select pg_temp.ask('cookie-paradise','V2-OUT',16094,2000,'v2')$q$,'tablet price: beyond ten miles refused');
select set_config('test.v2',pg_temp.ask('cookie-paradise','V2-OK',7644,1050,'v2')::text,true);
select test.assert_true((select price_version='v2' and driver_fee_cents=1050 and hoc_fee_cents=100 and payment_status='awaiting' from public.mi_tierra_deliveries where order_id=current_setting('test.v2')::uuid),'tablet price: exact v2 fee and one dollar saved, unpaid');
select test.assert_true(pg_temp.ask('cookie-paradise','V2-OK',7644,1050,'v2')=current_setting('test.v2')::uuid,'tablet price: the same request again makes no second order');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000c1',true);
set local role authenticated;
select test.assert_true(public.hoc_merchant_config('cookie-paradise')->>'price_version'='v2','tablet price: staff tablet reads its own rule');
select test.expect_error($q$select public.hoc_payment_action(current_setting('test.v2')::uuid,'confirm','shopify','PRACTICE-V2',4150,917)$q$,'tablet price: the old fee cannot confirm a v2 order');
select public.hoc_payment_action(current_setting('test.v2')::uuid,'confirm','shopify','PRACTICE-V2',4150,1150);
reset role;
select test.assert_true((select payment_status='confirmed' and payment_delivery_cents=1150 from public.mi_tierra_deliveries where order_id=current_setting('test.v2')::uuid),'tablet price: exact v2 fees confirm the order');
select test.assert_true((select bool_and(price_version='v1') from mt_private.hoc_merchants where slug<>'cookie-paradise'),'tablet price: no other merchant changed');
rollback;
