-- Run this before applying test-money.sql to a database with real history. It only reads.
-- Every "stop" line must be zero, or the upgrade refuses to run. "review" lines are for a person to
-- check. The rules are the same ones test-money.sql uses.
begin transaction read only;
with took as (
 select order_id from mt_private.hoc_pay_attempts where mode='sandbox' and charge_ref is not null
 union select order_id from mt_private.hoc_merchant_proofs where test
), sides as (
 select j.source_key,j.merchant_id,j.kind,case
  when j.kind in ('fee_collected','fee_refund') then (select a.mode='sandbox' from mt_private.hoc_pay_attempts a where a.id=split_part(j.source_key,':',2)::uuid)
  when j.kind<>'weekly_settlement' then case when exists(select 1 from took t where t.order_id=j.order_id) then true
   when exists(select 1 from mt_private.driver_earnings e where e.order_id=j.order_id) or exists(select 1 from mt_private.hoc_payment_receipts r where r.order_id=j.order_id) then false end end test
 from mt_private.hoc_pay_journals j
), shops as (
 select s.merchant_id,bool_or(d.test) has_test,bool_or(not d.test) has_real from (select distinct merchant_id from sides where kind='weekly_settlement') s
  left join sides d on d.merchant_id=s.merchant_id and d.kind='delivered_weekly' group by 1)
select 'stop' kind,'ledger entries with no proof of being test or real' what,(select count(*) from sides where test is null and kind<>'weekly_settlement') n
union all select 'stop','shops whose settlements could cover both test and real orders',(select count(*) from shops where has_test is not distinct from has_real)
union all select 'review','deliveries with driver pay but no payment receipt, these count as real unless a test payment is on record',(select count(*) from mt_private.driver_earnings e where not exists(select 1 from mt_private.hoc_payment_receipts r where r.order_id=e.order_id))
union all select 'review','deliveries with driver pay but nothing in the ledger',(select count(*) from mt_private.driver_earnings e where not exists(select 1 from mt_private.hoc_pay_journals j where j.source_key='delivered:'||e.order_id))
union all select 'review','deliveries that took a test payment, these become test',(select count(*) from mt_private.driver_earnings e where exists(select 1 from took t where t.order_id=e.order_id))
union all select 'review','mileage, GPS, hours, expense and HOC cost rows that will be unmarked',(select count(*) from mt_private.driver_mileage where voided_at is null)+(select count(*) from mt_private.driver_gps_runs where voided_at is null)+(select count(*) from mt_private.driver_hours where minutes>0)+(select count(*) from mt_private.driver_expenses where voided_at is null)+(select count(*) from mt_private.hoc_network_costs where voided_at is null)
order by 1 desc,2;
rollback;
