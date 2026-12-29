\set ON_ERROR_STOP on
begin;
select test.assert_true((select count(*)>0 and bool_and(dispatch_mode='HOC_POOL' and overflow_delay_seconds=240) from mt_private.hoc_merchants),'existing merchants remain pool mode');
select test.expect_error($q$update mt_private.hoc_merchants set dispatch_mode='MERCHANT_HYBRID'$q$,'mode activation blocked until full integration');
select test.expect_error($q$update mt_private.hoc_merchants set overflow_delay_seconds=179$q$,'overflow delay strict bounds');
select test.assert_true(not has_table_privilege('authenticated','mt_private.hoc_merchant_driver_membership','SELECT'),'no authenticated membership reads');
select test.assert_true(not has_table_privilege('service_role','mt_private.hoc_merchant_driver_membership','INSERT'),'service role cannot grant membership');
insert into auth.users values('00000000-0000-4000-8000-000000000051','synthetic-merchant-driver@example.test',now());
insert into mt_private.hoc_merchant_driver_membership(driver_id,merchant_id) values('00000000-0000-4000-8000-000000000051','mi-tierra');
select test.expect_error($q$update mt_private.hoc_merchant_driver_membership set active=true$q$,'merchant driver activation blocked');
rollback;
