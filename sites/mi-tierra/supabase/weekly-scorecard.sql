-- DRAFT. Read only weekly numbers for the network operator, from records that already exist.
-- Apply after hoc-pay.sql on a disposable database. Nothing is switched on and nobody is granted
-- a role. Missing facts come back as null or as a count of what is missing, never as a zero.
begin;
-- Which driver is which, by number only. At most one is the owner. Filled in by the database
-- owner after each driver's own access is approved. Never put a name here.
create table mt_private.hoc_driver_codes(
 driver_id uuid primary key references auth.users(id) on delete cascade,
 code text not null unique check(code ~ '^[0-9]{2}$'),
 is_owner boolean not null default false
);
create unique index hoc_driver_codes_one_owner on mt_private.hoc_driver_codes(is_owner) where is_owner;
alter table mt_private.hoc_driver_codes enable row level security;
revoke all on mt_private.hoc_driver_codes from public,anon,authenticated,service_role;

-- p_sandbox=false counts real orders only. An order paid through the sandbox is never one.
create function mt_private.hoc_weekly_scorecard(p_monday date,p_sandbox boolean default false) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;last_day date:=p_monday+6;
 t0 timestamptz:=p_monday::timestamp at time zone 'America/Indiana/Indianapolis';t1 timestamptz:=(p_monday+7)::timestamp at time zone 'America/Indiana/Indianapolis';
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501';end if;
 if p_monday is null or p_sandbox is null or extract(isodow from p_monday)<>1 or p_monday>today or p_monday<today-400 then raise exception 'Choose the Monday of a week';end if;
 return (with sandbox as (select distinct order_id from mt_private.hoc_pay_attempts where mode='sandbox' and charge_ref is not null),
 paid as (select r.order_id,r.merchant_id,r.provider,d.status,a.refunded_cents,(e.order_id is not null) delivered
  from mt_private.hoc_payment_receipts r left join public.mi_tierra_deliveries d on d.order_id=r.order_id
  left join mt_private.hoc_pay_attempts a on a.order_id=r.order_id and a.state='succeeded' left join mt_private.driver_earnings e on e.order_id=r.order_id
  where r.confirmed_at>=t0 and r.confirmed_at<t1 and (r.order_id in (select order_id from sandbox))=p_sandbox),
 done as (select e.* from mt_private.driver_earnings e where e.day between p_monday and last_day and (e.order_id in (select order_id from sandbox))=p_sandbox),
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
 'hoc_refunds_cents',(select -coalesce(sum(e.cents),0) from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id and e.account='processor_balance' where j.kind='fee_refund' and j.created_at>=t0 and j.created_at<t1 and (j.order_id in (select order_id from sandbox))=p_sandbox),
 -- Entered by hand from real statements. Null means nobody has entered any yet.
 'hoc_processing_cents',case when p_sandbox then null else (select sum(cents) from mt_private.hoc_network_costs where category='processing' and day between p_monday and last_day and voided_at is null) end,
 'hoc_other_cost_cents',case when p_sandbox then null else (select sum(cents) from mt_private.hoc_network_costs where category<>'processing' and day between p_monday and last_day and voided_at is null) end,
 'merchants',(select coalesce(jsonb_agg(jsonb_build_object('merchant_id',m.slug,'paid_orders',(select count(*) from paid where merchant_id=m.slug),'deliveries',(select count(*) from done where merchant_id=m.slug)) order by m.slug),'[]') from mt_private.hoc_merchants m),
 'drivers',(select coalesce(jsonb_agg(to_jsonb(x) order by x.code nulls last),'[]') from drivers x)));
end;$$;
create function public.hoc_weekly_scorecard(p_monday date,p_sandbox boolean default false) returns jsonb language sql stable security invoker set search_path='' as $$select mt_private.hoc_weekly_scorecard(p_monday,p_sandbox)$$;
revoke all on function public.hoc_weekly_scorecard(date,boolean),mt_private.hoc_weekly_scorecard(date,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hoc_weekly_scorecard(date,boolean),mt_private.hoc_weekly_scorecard(date,boolean) to authenticated;
commit;
