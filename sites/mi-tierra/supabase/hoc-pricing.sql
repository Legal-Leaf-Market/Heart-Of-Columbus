-- HOC delivery price rule v2, owner approved 2026-12-29. Apply after multi-driver and before
-- hoc-pay. NOT APPROVED FOR PRODUCTION. Existing rows and existing intake keep rule v1.
-- Whole meters: 3218 (2 mi), 12070 (7.5 mi), 16093 (10 mi), each rounded down.
-- Fee in cents: 600 up to 3218 m. Up to 12070 m it is
--   600 + 900 * (meters - 3218.688) / 8851.392, rounded half up to a whole cent,
-- where 3218.688 m is exactly 2 miles and 8851.392 m is exactly 5.5 miles. The formula is
-- multiplied by 1000 so only whole numbers are used. Up to 16093 m the fee is 2000.
-- app/delivery-pricing.mjs has the same formula, and the proof compares every meter.
begin;
lock table public.mi_tierra_deliveries in share row exclusive mode;
create function mt_private.hoc_driver_fee_v2(p_meters integer) returns integer language sql immutable parallel safe set search_path='' as $$
 select case when p_meters is null or p_meters<0 or p_meters>16093 then null
  when p_meters<=3218 then 600
  when p_meters<=12070 then 600+((1800*(1000*p_meters::bigint-3218688)+8851392)/17702784)::integer
  else 2000 end;
$$;
-- Scheduled deliveries are more than 7.5 and up to 10 driving miles. These are the approved
-- rules only. The tier itself stays closed, see hoc_pay_gate.
create function mt_private.hoc_scheduled_problem(p_subtotal_cents integer,p_pickup timestamptz,p_now timestamptz) returns text language sql stable set search_path='' as $$
 select case when p_subtotal_cents is null or p_pickup is null or p_now is null then 'invalid'
  when p_subtotal_cents<5000 then 'minimum'
  when p_pickup<p_now+interval '120 minutes' then 'notice'
  when (p_pickup at time zone 'America/Indiana/Indianapolis')::time>=time '11:30' and (p_pickup at time zone 'America/Indiana/Indianapolis')::time<time '13:00' then 'peak'
  else null end;
$$;
create function mt_private.hoc_scheduled_confirmed(p_pickup timestamptz,p_confirmed_at timestamptz) returns boolean language sql immutable set search_path='' as $$
 select coalesce(p_confirmed_at<=p_pickup-interval '60 minutes',false);
$$;
alter table public.mi_tierra_deliveries add column price_version text not null default 'v1';
alter table public.mi_tierra_deliveries drop constraint mi_tierra_deliveries_distance_meters_check;
alter table public.mi_tierra_deliveries drop constraint mi_tierra_deliveries_check;
alter table public.mi_tierra_deliveries add constraint hoc_delivery_price check(
 coalesce((price_version='v1' and distance_meters between 0 and 12070 and driver_fee_cents=500+round(500.0*distance_meters/12070)::integer)
  or (price_version='v2' and distance_meters between 0 and 16093 and driver_fee_cents=mt_private.hoc_driver_fee_v2(distance_meters)),false));
revoke all on function mt_private.hoc_driver_fee_v2(integer),mt_private.hoc_scheduled_problem(integer,timestamptz,timestamptz),mt_private.hoc_scheduled_confirmed(timestamptz,timestamptz) from public,anon,authenticated,service_role;
grant execute on function mt_private.hoc_driver_fee_v2(integer) to authenticated,service_role;
grant usage on schema mt_private to authenticated,service_role;
commit;
