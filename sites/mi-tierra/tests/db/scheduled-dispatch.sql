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
rollback;
