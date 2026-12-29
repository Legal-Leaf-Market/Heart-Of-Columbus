-- DRAFT. Apply only after multi-driver; pair with the versioned quote/checkout migration.
-- This deliberately does not replace legacy pricing constraints or payment/custody guards.
-- Scheduled intake starts disabled. No staff/driver grants or automatic enablement.
begin;
create table mt_private.hoc_schedule_config(singleton boolean primary key check(singleton),enabled boolean not null default false);
insert into mt_private.hoc_schedule_config(singleton) values(true);
alter table mt_private.hoc_schedule_config enable row level security;
revoke all on mt_private.hoc_schedule_config from public,anon,authenticated,service_role;
create table mt_private.hoc_scheduled_plans(
 order_id uuid primary key references public.mi_tierra_deliveries(order_id) on delete cascade,
 distance_meters integer not null check(distance_meters between 12071 and 16093),
 subtotal_cents integer not null check(subtotal_cents>=5000),
 pickup_at timestamptz not null, route_start timestamptz not null, route_end timestamptz not null,
 confirmed_at timestamptz, confirmed_by uuid,
 constraint hoc_schedule_confirm_shape check((confirmed_at is null)=(confirmed_by is null)),
 constraint hoc_schedule_window_shape check(route_start<=pickup_at and pickup_at<route_end and route_end-route_start<=interval '4 hours')
);
alter table mt_private.hoc_scheduled_plans enable row level security;
revoke all on mt_private.hoc_scheduled_plans from public,anon,authenticated,service_role;

create function mt_private.hoc_off_peak_window(p_start timestamptz,p_end timestamptz) returns boolean
language plpgsql stable set search_path='' as $$
begin
 if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end) or p_end<=p_start or p_end-p_start>interval '4 hours' then return false;end if;
 return not exists(select 1 from pg_catalog.generate_series(pg_catalog.date_trunc('minute',p_start),p_end-interval '1 microsecond',interval '1 minute') g(t)
 where (g.t at time zone 'America/Indiana/Indianapolis')::time>=time '11:30' and (g.t at time zone 'America/Indiana/Indianapolis')::time<time '13:00');
end;$$;
revoke all on function mt_private.hoc_off_peak_window(timestamptz,timestamptz) from public,anon,authenticated,service_role;

-- Only the route-verifying backend may mint a plan. No user-supplied window or batching exemption.
create function public.hoc_set_scheduled_plan(p_id uuid,p_start timestamptz,p_end timestamptz) returns boolean
language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries; o public.mi_tierra_orders; p mt_private.hoc_scheduled_plans;
begin
 if not exists(select 1 from mt_private.hoc_schedule_config where singleton and enabled) then raise exception 'Scheduled delivery disabled';end if;
 select * into d from public.mi_tierra_deliveries where order_id=p_id for update;
 if not found or d.distance_meters not between 12071 and 16093 or d.status not in ('new','accepted','ready') then raise exception 'Scheduled plan unavailable';end if;
 select * into strict o from public.mi_tierra_orders where id=p_id;
 if o.subtotal_cents<5000 or o.pickup_time-o.created_at<interval '2 hours' or p_start is null or p_end is null or p_start<o.created_at or p_start>o.pickup_time or o.pickup_time>=p_end or not mt_private.hoc_off_peak_window(p_start,p_end) then raise exception 'Scheduled plan ineligible';end if;
 select * into p from mt_private.hoc_scheduled_plans where order_id=p_id;
 if found then
   if (p.distance_meters,p.subtotal_cents,p.pickup_at,p.route_start,p.route_end) is distinct from (d.distance_meters,o.subtotal_cents,o.pickup_time,p_start,p_end) then raise exception 'Plan changed; cancel and rebook';end if;
   return true;
 end if;
 -- An existing confirmed receipt cannot be repurposed into a different plan.
 if d.payment_status not in ('awaiting','link_sent') then raise exception 'Plan must precede payment';end if;
 insert into mt_private.hoc_scheduled_plans(order_id,distance_meters,subtotal_cents,pickup_at,route_start,route_end) values(p_id,d.distance_meters,o.subtotal_cents,o.pickup_time,p_start,p_end);
 return true;
end;$$;
revoke all on function public.hoc_set_scheduled_plan(uuid,timestamptz,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.hoc_set_scheduled_plan(uuid,timestamptz,timestamptz) to service_role;

-- Merchant confirms the exact planned pickup at least 60 minutes beforehand. No admin spoof.
create function public.hoc_confirm_scheduled_pickup(p_id uuid,p_pickup timestamptz) returns boolean
language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries; o public.mi_tierra_orders; p mt_private.hoc_scheduled_plans; ts timestamptz;
begin
 select * into d from public.mi_tierra_deliveries where order_id=p_id and mt_private.hoc_staff_for((select merchant_id from public.mi_tierra_orders where id=p_id)) for update;
 ts:=clock_timestamp();
 if not found or d.status not in ('new','accepted','ready') then raise exception 'Scheduled confirmation unavailable';end if;
 -- The switch stops new business. An order that is already paid keeps moving.
 if d.payment_status is distinct from 'confirmed' and not exists(select 1 from mt_private.hoc_schedule_config where singleton and enabled) then raise exception 'Scheduled delivery disabled';end if;
 select * into strict o from public.mi_tierra_orders where id=p_id;
 if not mt_private.hoc_staff_for(o.merchant_id) then raise exception 'Scheduled confirmation unavailable' using errcode='42501';end if;
 select * into p from mt_private.hoc_scheduled_plans where order_id=p_id;
 if not found or p_pickup is distinct from p.pickup_at or (d.distance_meters,o.subtotal_cents,o.pickup_time) is distinct from (p.distance_meters,p.subtotal_cents,p.pickup_at) then raise exception 'Plan changed';end if;
 if p.confirmed_at is not null then return true;end if;
 if ts<o.created_at or ts>p.pickup_at-interval '60 minutes' then raise exception 'Confirmation deadline missed';end if;
 update mt_private.hoc_scheduled_plans set confirmed_at=ts,confirmed_by=auth.uid() where order_id=p_id;
 return true;
end;$$;
revoke all on function public.hoc_confirm_scheduled_pickup(uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.hoc_confirm_scheduled_pickup(uuid,timestamptz) to authenticated;

-- A separate trigger adds restrictions; it cannot bypass the existing payment, availability,
-- custody or earnings triggers. Do not block recovery, failed delivery, or actual handoff.
-- The switch is read at intake and when a plan is made, never here for an existing order: the
-- customer may already have been charged, so the receipt, dispatch and pickup must still work.
create function mt_private.hoc_schedule_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare o public.mi_tierra_orders; p mt_private.hoc_scheduled_plans; ts timestamptz:=clock_timestamp(); require_plan boolean:=false; require_dispatch boolean:=false; require_pickup boolean:=false;
begin
 if new.distance_meters>16093 then raise exception 'Outside HOC territory';end if;
 if tg_op='UPDATE' and new.distance_meters is distinct from old.distance_meters then raise exception 'Delivery quote is immutable';end if;
 if new.distance_meters<=12070 then return new;end if;
 if tg_op='INSERT' then
  if not exists(select 1 from mt_private.hoc_schedule_config where singleton and enabled) then raise exception 'Scheduled delivery disabled';end if;
  select * into strict o from public.mi_tierra_orders where id=new.order_id;
  if o.subtotal_cents<5000 or o.pickup_time-o.created_at<interval '2 hours' then raise exception 'Scheduled delivery ineligible';end if;
  if new.status<>'new' or new.payment_status<>'awaiting' then raise exception 'Scheduled intake must start unpaid';end if;
  return new;
 end if;
 require_dispatch := (new.status='assigned' and (old.status<>'assigned' or (new.assigned_driver_id is not null and new.assigned_driver_id is distinct from old.assigned_driver_id)));
 require_pickup := new.status='picked_up' and old.status<>'picked_up';
 require_plan := require_dispatch or require_pickup or (new.payment_status='confirmed' and old.payment_status is distinct from new.payment_status);
 if not require_plan then return new;end if;
 select * into strict o from public.mi_tierra_orders where id=new.order_id;
 select * into p from mt_private.hoc_scheduled_plans where order_id=new.order_id;
 if not found or (new.distance_meters,o.subtotal_cents,o.pickup_time) is distinct from (p.distance_meters,p.subtotal_cents,p.pickup_at) or o.subtotal_cents<5000 or o.pickup_time-o.created_at<interval '2 hours' or p.route_start<o.created_at or not mt_private.hoc_off_peak_window(p.route_start,p.route_end) then raise exception 'Verified scheduled plan required';end if;
 -- Dispatch and claim close at the pickup time. A driver who already has the order may collect it
 -- late, until the approved route ends. The whole route was just checked against the lunch peak.
 if (require_dispatch or require_pickup) and (p.confirmed_at is null or p.confirmed_by is null or p.confirmed_at<o.created_at or p.confirmed_at>p.pickup_at-interval '60 minutes' or ts<p.confirmed_at or ts<p.route_start or ts>=p.route_end or (require_dispatch and ts>p.pickup_at)) then raise exception 'Scheduled dispatch not ready';end if;
 return new;
end;$$;
revoke all on function mt_private.hoc_schedule_guard() from public,anon,authenticated,service_role;
create trigger hoc_schedule_guard before insert or update on public.mi_tierra_deliveries for each row execute function mt_private.hoc_schedule_guard();
commit;
