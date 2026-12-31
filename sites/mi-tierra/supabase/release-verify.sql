-- Run this straight after the release in RELEASE.md, before anything is switched on. It only reads.
-- Every "must be zero" line must be 0. "check" lines are compared with the numbers from before.
begin transaction read only;
with fn as (
 select p.oid,n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' as name,p.proname,p.prosecdef,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','mt_private') and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
), tab as (select c.oid,n.nspname||'.'||c.relname as name,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='mt_private' and c.relkind='r')
select 'must be zero' kind,'HOC Pay switched on' what,(select count(*) from mt_private.hoc_pay_gate where sandbox_enabled) n
union all select 'must be zero','real signed payments switched on',(select count(*) from mt_private.hoc_paid_gate where live_enabled)
union all select 'must be zero','scheduled delivery switched on',(select count(*) from mt_private.hoc_schedule_config where enabled)
union all select 'must be zero','shops moved off the old price, staff confirmation or HOC drivers',(select count(*) from mt_private.hoc_merchants where price_version<>'v1' or payment_proof<>'staff' or dispatch_mode<>'HOC_POOL')
union all select 'must be zero','shops other than Mi Tierra with live intake',(select count(*) from mt_private.hoc_merchants where intake_enabled and slug<>'mi-tierra')
union all select 'must be zero','signed or test payment records',(select count(*) from mt_private.hoc_merchant_proofs)+(select count(*) from mt_private.hoc_pay_attempts)
union all select 'must be zero','ledger entries, nothing is billed for the past',(select count(*) from mt_private.hoc_pay_journals)+(select count(*) from mt_private.hoc_shop_payments)
union all select 'must be zero','old deliveries marked as test',(select count(*) from mt_private.driver_earnings where test)
union all select 'must be zero','private tables open to the public or to signed in users',(select count(*) from tab where not relrowsecurity or has_table_privilege('anon',oid,'select,insert,update,delete') or has_table_privilege('authenticated',oid,'select,insert,update,delete'))
union all select 'must be zero','private functions open to the public',(select count(*) from fn where name like 'mt_private.%' and has_function_privilege('anon',oid,'execute'))
union all select 'must be zero','shop payment functions missing or closed to operators',(select 3-count(*) from fn where name like 'public.hoc\_shop\_%' and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute'))
union all select 'must be zero','private functions with owner rights and no fixed search path',(select count(*) from fn where prosecdef and not coalesce(proconfig::text like '%search_path=%',false))
union all select 'check','completed deliveries on record',(select count(*) from mt_private.driver_earnings)
union all select 'check','approved driver emails',(select count(*) from mt_private.driver_invited)
union all select 'check','network operators',(select count(*) from mt_private.hoc_network_operators)
union all select 'check','open orders not yet with a driver',(select count(*) from public.mi_tierra_deliveries where status in ('new','accepted','ready','returned'))
order by 1 desc,2;
rollback;
