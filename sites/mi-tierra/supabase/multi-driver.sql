-- Multi-driver foundation. Apply AFTER universal-payments and network-operations.
-- Drain active offers/custody first: no guessed historical assignment.
begin;
lock table public.mi_tierra_deliveries in access exclusive mode;
do $$ begin
 if exists(select 1 from public.mi_tierra_deliveries where status in ('assigned','picked_up','failed'))
 then raise exception 'Drain dispatch and custody before multi-driver migration'; end if;
end $$;
-- Extend the existing verified-email allowlist; only an administrator can write it.
-- No new identity is granted by this migration.
alter table mt_private.driver_invited drop constraint driver_invited_email_check;
alter table mt_private.driver_invited add constraint driver_invited_email_check check(
 email=lower(btrim(email)) and email like '%_@_%._%' and char_length(email)<=254);
alter table mt_private.driver_invited add column display_name text check(char_length(display_name) between 1 and 80);
update mt_private.driver_invited set display_name='Jake' where email='jake@heartofcolumbus.shop';
alter table public.mi_tierra_deliveries add column assigned_driver_id uuid;
create index hoc_delivery_driver_active on public.mi_tierra_deliveries(assigned_driver_id,status);
-- Preserve earned history if an auth identity is later deleted. IDs are
-- immutable source references, not authorization; authorization still uses verified grants.
alter table mt_private.driver_earnings drop constraint driver_earnings_driver_id_fkey;

-- Driver-specific presence; merchant dispatch retains aggregate availability.
create function mt_private.hoc_my_driver_available() returns boolean
language plpgsql stable security definer set search_path='' as $$
declare available boolean;
begin
 if not mt_private.mt_is_driver() then return false; end if;
 if pg_catalog.to_regclass('mt_private.driver_push_device') is not null then
  execute $sql$select exists(select 1 from mt_private.driver_presence p
    where p.driver_id=auth.uid() and p.available and
      (p.heartbeat_at>now()-interval '3 minutes' or (p.background_until>now() and
      exists(select 1 from mt_private.driver_push_device d where d.driver_id=p.driver_id and d.verified_at is not null))))$sql$ into available;
  return available;
 end if;
 return exists(select 1 from mt_private.driver_presence p where p.driver_id=auth.uid()
   and p.available and p.heartbeat_at>now()-interval '3 minutes');
end;$$;
revoke all on function mt_private.hoc_my_driver_available() from public,anon,authenticated,service_role;

-- Existing browser RPC signature, but serialized first-accept ownership.
create or replace function mt_private.mt_driver_offer(p_id uuid,p_attempt integer,p_accept boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501'; end if;
 if p_id is null or p_attempt is null or p_accept is null then raise exception 'Offer response required'; end if;
 select * into d from public.mi_tierra_deliveries where order_id=p_id for update;
 if not found or d.attempt<>p_attempt or d.status<>'assigned' or
   (d.assigned_driver_id is not null and d.assigned_driver_id<>auth.uid())
 then raise exception 'Offer changed'; end if;
 if p_accept then
  if d.assigned_driver_id=auth.uid() and d.driver_accepted_attempt=p_attempt then return true; end if;
  if not mt_private.hoc_my_driver_available() then raise exception 'Go online before accepting'; end if;
  update public.mi_tierra_deliveries set assigned_driver_id=auth.uid(),driver_accepted_at=now(),
   driver_accepted_attempt=p_attempt,updated_at=now(),
   events=events||jsonb_build_array(jsonb_build_object('event','driver_accepted','attempt',attempt,'at',now(),'actor',auth.uid()))
   where order_id=p_id;
 else
  -- Decline before pickup releases only this driver's claim. If no other driver
  -- is available, preserve the merchant's old ready-to-dispatch recovery path.
  perform mt_private.mt_driver_set_available(false);
  update public.mi_tierra_deliveries set assigned_driver_id=null,driver_accepted_at=null,driver_accepted_attempt=null,
   status=case when mt_private.hoc_driver_available() then 'assigned' else 'ready' end,
   updated_at=now(),events=events||jsonb_build_array(jsonb_build_object('event','driver_declined','attempt',attempt,'at',now(),'actor',auth.uid()))
   where order_id=p_id;
 end if;
 return true;
end;$$;


create or replace function mt_private.mt_delivery_action(p_id uuid,p_event text,p_attempt integer,p_reason text default null,p_confirm boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries; allowed boolean:=false; next_state text; next_attempt integer;
begin
 select * into d from public.mi_tierra_deliveries where order_id=p_id and (mt_private.mt_is_driver() or mt_private.hoc_staff_for((select merchant_id from public.mi_tierra_orders where id=p_id))) for update;
 if not found or p_attempt is null or d.attempt<>p_attempt then raise exception 'Delivery attempt changed';end if;
 if mt_private.hoc_staff_for((select merchant_id from public.mi_tierra_orders where id=p_id)) then
  allowed:=case p_event when 'accepted' then d.status='new' when 'ready' then d.status='accepted' when 'assigned' then d.status='ready' when 'returned' then d.status='failed' and p_confirm when 'rescheduled' then d.status='returned' when 'cancelled' then d.status in ('new','accepted','ready','assigned','returned') and p_confirm else false end;
 end if;
 if mt_private.mt_is_driver() and d.assigned_driver_id=auth.uid() then
  allowed:=allowed or case p_event when 'picked_up' then d.status='assigned' when 'handed_off' then d.status='picked_up' and p_confirm when 'failed' then d.status='picked_up' and coalesce(p_reason in ('recipient_unavailable','address_inaccessible','other'),false) else false end;
 end if;
 if not coalesce(allowed,false) then raise exception 'Delivery action unavailable' using errcode='42501';end if;
 next_state:=case when p_event='rescheduled' then 'assigned' else p_event end;
 next_attempt:=d.attempt+case when p_event in ('assigned','rescheduled') then 1 else 0 end;
 update public.mi_tierra_deliveries set status=next_state,attempt=next_attempt,updated_at=now(),
 events=events||jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('event',p_event,'attempt',next_attempt,'at',now(),'actor',auth.uid(),'reason',case when p_event='failed' then p_reason else null end))) where order_id=p_id;
 if p_event in ('accepted','handed_off','cancelled') then
  update public.mi_tierra_orders set status=case p_event when 'handed_off' then 'completed' else p_event end,status_changed_at=now(),status_changed_by=auth.uid(),cancel_confirmed_by=case when p_event='cancelled' then 'Dispatch confirmed customer informed' else null end where id=p_id;
 end if;
 return jsonb_build_object('status',next_state,'attempt',next_attempt);
end;$$;

create or replace function mt_private.mt_driver_dispatch_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='assigned' and old.status is distinct from new.status and not mt_private.hoc_driver_available() then raise exception 'Driver is offline; do not dispatch';end if;
 if new.status='assigned' and old.status is distinct from new.status then
  new.assigned_driver_id=null;
 end if;
 if new.status in ('picked_up','handed_off','failed') and old.status is distinct from new.status then
  if not mt_private.mt_is_driver() or old.assigned_driver_id is distinct from auth.uid()
   or new.assigned_driver_id is distinct from old.assigned_driver_id
  then raise exception 'Assigned driver only' using errcode='42501'; end if;
 end if;
 if new.status='handed_off' and old.status is distinct from new.status then
  if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
  insert into mt_private.driver_earnings(order_id,driver_id,day,delivered_at,driver_cents,hoc_cents,merchant_id) values(new.order_id,new.assigned_driver_id,(now() at time zone 'America/Indiana/Indianapolis')::date,now(),new.driver_fee_cents,new.hoc_fee_cents,(select merchant_id from public.mi_tierra_orders where id=new.order_id)) on conflict(order_id) do nothing;
 end if;
 return new;
end;$$;

create or replace function mt_private.mt_driver_jobs() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'merchant_id',m.slug,'merchant_name',m.name,'pickup_address',d.pickup_address,'order_number',o.order_number,'customer_name',case when d.assigned_driver_id=auth.uid() then o.customer_name else null end,'customer_phone',case when d.assigned_driver_id=auth.uid() then o.customer_phone else null end,'pickup_time',o.pickup_time,'order_items',case when d.assigned_driver_id=auth.uid() then o.order_items else '[]'::jsonb end,'subtotal_cents',case when d.assigned_driver_id=auth.uid() then o.subtotal_cents else null end,'delivery',jsonb_build_object('address',case when d.assigned_driver_id=auth.uid() then d.address else null end,'city',case when d.assigned_driver_id=auth.uid() then d.city else null end,'state',case when d.assigned_driver_id=auth.uid() then d.state else null end,'zip',case when d.assigned_driver_id=auth.uid() then d.zip else null end,'notes',case when d.assigned_driver_id=auth.uid() then d.notes else null end,'distance_meters',d.distance_meters,'driver_fee_cents',d.driver_fee_cents,'status',d.status,'attempt',d.attempt,'driver_accepted',coalesce(d.assigned_driver_id=auth.uid() and d.driver_accepted_attempt=d.attempt,false))) order by o.pickup_time) from public.mi_tierra_deliveries d join public.mi_tierra_orders o on o.id=d.order_id join mt_private.hoc_merchants m on m.slug=o.merchant_id where d.attempt>0 and ((d.assigned_driver_id=auth.uid() and d.status in ('assigned','picked_up','failed')) or (d.assigned_driver_id is null and d.status='assigned' and mt_private.hoc_my_driver_available()))),'[]'::jsonb);
end;$$;

create or replace function mt_private.mt_driver_operations(p_day date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_day is null or p_day>today or p_day<today-90 then raise exception 'Invalid report date';end if;
 return jsonb_build_object(
 'available',mt_private.hoc_my_driver_available(),
 'batch',coalesce((select jsonb_agg(x.id order by x.pos) from mt_private.driver_batch b cross join lateral unnest(b.order_ids) with ordinality x(id,pos) join public.mi_tierra_deliveries d on d.order_id=x.id and d.status in ('assigned','picked_up') and d.driver_accepted_attempt=d.attempt and d.assigned_driver_id=auth.uid() where b.driver_id=auth.uid()),'[]'::jsonb),
 'earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day=p_day),
 'mileage',coalesce((select jsonb_agg(jsonb_build_object('id',id,'source','odometer','start_tenths',start_tenths,'end_tenths',end_tenths) order by start_tenths) from mt_private.driver_mileage where driver_id=auth.uid() and day=p_day and voided_at is null),'[]'::jsonb)||coalesce((select jsonb_agg(jsonb_build_object('id',id,'source','gps','start_tenths',0,'end_tenths',miles_tenths) order by created_at) from mt_private.driver_gps_runs where driver_id=auth.uid() and day=p_day and voided_at is null),'[]'::jsonb));
end;$$;

create or replace function mt_private.mt_driver_pnl(p_start date,p_end date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_start is null or p_end is null or p_start>p_end or p_end>today or p_start<today-90 then raise exception 'Invalid report period';end if;
 return jsonb_build_object(
 'merchants',coalesce((select jsonb_agg(to_jsonb(x) order by x.merchant_id) from (select e.merchant_id,m.name,count(*) orders,sum(e.driver_cents) driver_cents from mt_private.driver_earnings e join mt_private.hoc_merchants m on m.slug=e.merchant_id where e.driver_id=auth.uid() and e.day between p_start and p_end group by e.merchant_id,m.name) x),'[]'::jsonb),
 'earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day between p_start and p_end),
 'miles_tenths',(select coalesce(sum(end_tenths-start_tenths),0) from mt_private.driver_mileage where driver_id=auth.uid() and day between p_start and p_end and voided_at is null)+(select coalesce(sum(miles_tenths),0) from mt_private.driver_gps_runs where driver_id=auth.uid() and day between p_start and p_end and voided_at is null),
 'minutes',(select coalesce(sum(minutes),0) from mt_private.driver_hours where driver_id=auth.uid() and day between p_start and p_end),
 'expenses',coalesce((select jsonb_agg(jsonb_build_object('id',id,'day',day,'category',category,'cents',cents) order by day,created_at) from mt_private.driver_expenses where driver_id=auth.uid() and day between p_start and p_end and voided_at is null),'[]'::jsonb));
end;$$;

create or replace function mt_private.mt_driver_save_batch(p_ids uuid[]) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_ids is null or cardinality(p_ids)>3 or cardinality(p_ids)<>(select count(distinct x) from unnest(p_ids) x) then raise exception 'Choose up to three unique orders';end if;
 if exists(select 1 from unnest(p_ids) x where not exists(select 1 from public.mi_tierra_deliveries d where d.order_id=x and d.status in ('assigned','picked_up') and d.attempt>0 and d.driver_accepted_attempt=d.attempt and d.assigned_driver_id=auth.uid())) then raise exception 'Only active assigned orders can be batched';end if;
 insert into mt_private.driver_batch(driver_id,order_ids) values(auth.uid(),p_ids) on conflict(driver_id) do update set order_ids=excluded.order_ids;
 return true;
end;$$;

-- Owner-only immutable source feed for Crossroads Books; no customer data,
-- no cash movements, no implicit assertion the earnings were paid.
create function mt_private.hoc_driver_earnings_source(p_start date,p_end date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501'; end if;
 if p_start is null or p_end is null or p_start>p_end or p_end>today or p_start<today-366 then
  raise exception 'Invalid reporting period'; end if;
 return jsonb_build_object(
  'currency','USD','basis','earned_not_paid',
  'sources',coalesce((select jsonb_agg(jsonb_build_object(
    'sourceRef','hoc:delivery:'||order_id::text,'sourceId',order_id,'entryDate',day,
    'driverId',driver_id,'merchantId',merchant_id,'driverEarnedCents',driver_cents,'hocEarnedCents',hoc_cents
  ) order by day,order_id) from mt_private.driver_earnings where day between p_start and p_end),'[]'::jsonb),
  'drivers',coalesce((select jsonb_agg(to_jsonb(x) order by x.driver_id) from
    (select e.driver_id,i.display_name,count(*) orders,sum(e.driver_cents) earned_cents
     from mt_private.driver_earnings e left join auth.users u on u.id=e.driver_id
     left join mt_private.driver_invited i on i.email=lower(u.email)
     where e.day between p_start and p_end group by e.driver_id,i.display_name) x),'[]'::jsonb));
end;$$;
create function public.hoc_driver_earnings_source(p_start date,p_end date) returns jsonb
language sql stable security invoker set search_path='' as $$
 select mt_private.hoc_driver_earnings_source(p_start,p_end);
$$;
revoke all on function public.hoc_driver_earnings_source(date,date),mt_private.hoc_driver_earnings_source(date,date) from public,anon,authenticated,service_role;
grant execute on function public.hoc_driver_earnings_source(date,date),mt_private.hoc_driver_earnings_source(date,date) to authenticated;

-- Operator recovery is deliberately not a delivery-completion or custody-transfer override.
-- The operator must verify the parcel is physically at the merchant counter.
-- No new driver assignment, handoff, earnings, refund, or payment changes occur here.
create function mt_private.hoc_recovery_queue() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object(
  'order_id',d.order_id,'order_number',o.order_number,'merchant_name',m.name,
  'driver_id',d.assigned_driver_id,'driver_name',i.display_name,'status',d.status,'attempt',d.attempt,
  'driver_authorized',u.email_confirmed_at is not null and i.email is not null
 ) order by d.updated_at,d.order_id)
 from public.mi_tierra_deliveries d join public.mi_tierra_orders o on o.id=d.order_id
 join mt_private.hoc_merchants m on m.slug=o.merchant_id
 left join auth.users u on u.id=d.assigned_driver_id
 left join mt_private.driver_invited i on lower(u.email)=i.email
 where d.assigned_driver_id is not null and d.status in ('assigned','picked_up','failed')),'[]'::jsonb);
end;$$;
create function public.hoc_recovery_queue() returns jsonb
language sql stable security invoker set search_path='' as $$ select mt_private.hoc_recovery_queue(); $$;

create function mt_private.hoc_recover_to_counter(
 p_id uuid,p_attempt integer,p_driver uuid,p_status text,p_reason text,p_confirm boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries; next_state text; event_name text;
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501'; end if;
 if p_confirm is distinct from true or p_id is null or p_attempt is null or p_driver is null
 or p_status is null or p_status not in ('assigned','picked_up','failed')
 or p_reason is null or p_reason not in ('driver_unavailable','driver_revoked','operator_verified_return')
 then raise exception 'Confirm physical custody at the merchant counter and choose a recovery reason'; end if;
 select * into d from public.mi_tierra_deliveries where order_id=p_id for update;
 if not found or d.attempt is distinct from p_attempt or d.status is distinct from p_status
 or d.assigned_driver_id is distinct from p_driver then raise exception 'Delivery changed; refresh recovery queue'; end if;
 -- Serialize with driver claim/pickup/handoff and recheck after the row lock.
 -- For pre-pickup recovery, ready is subject to the existing paid-delivery trigger.
 -- For custody recovery, returned means the merchant has physically received the item.
 next_state:=case when d.status='assigned' then 'ready' else 'returned' end;
 event_name:=case when d.status='assigned' then 'operator_released_at_counter' else 'operator_confirmed_return' end;
 update public.mi_tierra_deliveries set status=next_state,assigned_driver_id=null,
  driver_accepted_at=null,driver_accepted_attempt=null,updated_at=now(),
  events=events||jsonb_build_array(jsonb_build_object('event',event_name,'attempt',d.attempt,
   'at',now(),'actor',auth.uid(),'previous_driver',p_driver,'previous_status',d.status,'reason',p_reason,'counter_confirmed',true))
 where order_id=p_id;
 -- Batch reads already exclude jobs no longer assigned; avoid touching the driver's concurrent batch row here.
 return jsonb_build_object('status',next_state,'attempt',d.attempt);
end;$$;
create function public.hoc_recover_to_counter(p_id uuid,p_attempt integer,p_driver uuid,p_status text,p_reason text,p_confirm boolean)
returns jsonb language sql security invoker set search_path='' as $$
 select mt_private.hoc_recover_to_counter(p_id,p_attempt,p_driver,p_status,p_reason,p_confirm);
$$;
revoke all on function public.hoc_recovery_queue(),mt_private.hoc_recovery_queue(),
 public.hoc_recover_to_counter(uuid,integer,uuid,text,text,boolean),mt_private.hoc_recover_to_counter(uuid,integer,uuid,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hoc_recovery_queue(),mt_private.hoc_recovery_queue(),
 public.hoc_recover_to_counter(uuid,integer,uuid,text,text,boolean),mt_private.hoc_recover_to_counter(uuid,integer,uuid,text,text,boolean) to authenticated;
commit;
