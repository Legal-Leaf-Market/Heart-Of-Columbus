-- Driver offer acknowledgment and reviewed, aggregate GPS mileage.
alter table public.mi_tierra_deliveries add column driver_accepted_at timestamptz;
alter table public.mi_tierra_deliveries add column driver_accepted_attempt integer;
-- Drivers with existing custody remain able to finish work.
update public.mi_tierra_deliveries set driver_accepted_at=updated_at,driver_accepted_attempt=attempt where status in ('picked_up','failed','handed_off');
create function mt_private.mt_driver_offer(p_id uuid,p_attempt integer,p_accept boolean) returns boolean language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_accept is null then raise exception 'Offer response required';end if;
 select * into d from public.mi_tierra_deliveries where order_id=p_id for update;
 if not found or d.attempt<>p_attempt or d.status<>'assigned' then raise exception 'Offer changed';end if;
 if p_accept then
  if d.driver_accepted_attempt=p_attempt then return true;end if;
  update public.mi_tierra_deliveries set driver_accepted_at=now(),driver_accepted_attempt=p_attempt,updated_at=now(),events=events||jsonb_build_array(jsonb_build_object('event','driver_accepted','attempt',attempt,'at',now(),'actor',auth.uid())) where order_id=p_id;
 else
  -- Declining is permitted before custody, goes offline and returns to ready.
  perform mt_private.mt_driver_set_available(false);
  update public.mi_tierra_deliveries set status='ready',driver_accepted_at=null,driver_accepted_attempt=null,updated_at=now(),events=events||jsonb_build_array(jsonb_build_object('event','driver_declined','attempt',attempt,'at',now(),'actor',auth.uid())) where order_id=p_id;
 end if;
 return true;
end;$$;
create function mt_private.mt_driver_ack_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='assigned' and old.status is distinct from new.status then new.driver_accepted_at=null;new.driver_accepted_attempt=null;end if;
 if new.status='picked_up' and old.status is distinct from new.status and new.driver_accepted_attempt is distinct from new.attempt then raise exception 'Accept the offer before collecting';end if;
 return new;
end;$$;
create trigger mt_driver_ack_guard before update of status on public.mi_tierra_deliveries for each row execute function mt_private.mt_driver_ack_guard();
revoke all on function mt_private.mt_driver_ack_guard() from public,anon,authenticated;
create or replace function mt_private.mt_driver_jobs() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'order_number',o.order_number,'customer_name',o.customer_name,'customer_phone',o.customer_phone,'pickup_time',o.pickup_time,'order_items',o.order_items,'subtotal_cents',o.subtotal_cents,'delivery',jsonb_build_object('address',d.address,'city',d.city,'state',d.state,'zip',d.zip,'notes',d.notes,'distance_meters',d.distance_meters,'driver_fee_cents',d.driver_fee_cents,'hoc_fee_cents',d.hoc_fee_cents,'status',d.status,'attempt',d.attempt,'driver_accepted',coalesce(d.driver_accepted_attempt=d.attempt,false))) order by o.pickup_time) from public.mi_tierra_deliveries d join public.mi_tierra_orders o on o.id=d.order_id where d.status in ('assigned','picked_up','failed') and d.attempt>0),'[]'::jsonb);
end;$$;
create table mt_private.driver_gps_runs (
 id uuid primary key, driver_id uuid not null references auth.users(id) on delete cascade,
 day date not null, miles_tenths integer not null check(miles_tenths between 1 and 5000),
 created_at timestamptz not null default now(),voided_at timestamptz
);
alter table mt_private.driver_gps_runs enable row level security;
revoke all on mt_private.driver_gps_runs from public,anon,authenticated;
create index mt_gps_driver_day on mt_private.driver_gps_runs(driver_id,day);
create function mt_private.mt_driver_gps_log(p_id uuid,p_day date,p_miles integer) returns boolean language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_id is null or p_day is null or p_day>today or p_day<today-90 or p_miles is null or p_miles not between 1 and 5000 then raise exception 'Invalid GPS mileage';end if;
 perform pg_advisory_xact_lock(hashtext(auth.uid()::text||':mileage'));
 if exists(select 1 from mt_private.driver_mileage where driver_id=auth.uid() and day=p_day and voided_at is null) then raise exception 'Use only one mileage method per date';end if;
 insert into mt_private.driver_gps_runs(id,driver_id,day,miles_tenths) values(p_id,auth.uid(),p_day,p_miles) on conflict(id) do nothing;
 if not exists(select 1 from mt_private.driver_gps_runs where id=p_id and driver_id=auth.uid() and day=p_day and miles_tenths=p_miles and voided_at is null) then raise exception 'GPS entry conflict';end if;
 return true;
end;$$;
create function mt_private.mt_driver_gps_void(p_id uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 update mt_private.driver_gps_runs set voided_at=now() where id=p_id and driver_id=auth.uid() and voided_at is null;return found;
end;$$;
create function mt_private.mt_mileage_method_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from mt_private.driver_gps_runs where driver_id=new.driver_id and day=new.day and voided_at is null) then raise exception 'Use only one mileage method per date';end if;return new;
end;$$;
create trigger mt_mileage_method_guard before insert on mt_private.driver_mileage for each row execute function mt_private.mt_mileage_method_guard();
revoke all on function mt_private.mt_mileage_method_guard() from public,anon,authenticated;
create or replace function mt_private.mt_driver_operations(p_day date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_day is null or p_day>today or p_day<today-90 then raise exception 'Invalid report date';end if;
 return jsonb_build_object(
 'available',mt_private.mt_driver_presence(),
 'batch',coalesce((select jsonb_agg(x.id order by x.pos) from mt_private.driver_batch b cross join lateral unnest(b.order_ids) with ordinality x(id,pos) join public.mi_tierra_deliveries d on d.order_id=x.id and d.status in ('assigned','picked_up') and d.driver_accepted_attempt=d.attempt where b.driver_id=auth.uid()),'[]'::jsonb),
 'earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0),'hoc_cents',coalesce(sum(hoc_cents),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day=p_day),
 'mileage',coalesce((select jsonb_agg(jsonb_build_object('id',id,'source','odometer','start_tenths',start_tenths,'end_tenths',end_tenths) order by start_tenths) from mt_private.driver_mileage where driver_id=auth.uid() and day=p_day and voided_at is null),'[]'::jsonb)||coalesce((select jsonb_agg(jsonb_build_object('id',id,'source','gps','start_tenths',0,'end_tenths',miles_tenths) order by created_at) from mt_private.driver_gps_runs where driver_id=auth.uid() and day=p_day and voided_at is null),'[]'::jsonb));
end;$$;
create or replace function mt_private.mt_driver_pnl(p_start date,p_end date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_start is null or p_end is null or p_start>p_end or p_end>today or p_start<today-90 then raise exception 'Invalid report period';end if;
 return jsonb_build_object(
 'earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0),'hoc_cents',coalesce(sum(hoc_cents),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day between p_start and p_end),
 'miles_tenths',(select coalesce(sum(end_tenths-start_tenths),0) from mt_private.driver_mileage where driver_id=auth.uid() and day between p_start and p_end and voided_at is null)+(select coalesce(sum(miles_tenths),0) from mt_private.driver_gps_runs where driver_id=auth.uid() and day between p_start and p_end and voided_at is null),
 'minutes',(select coalesce(sum(minutes),0) from mt_private.driver_hours where driver_id=auth.uid() and day between p_start and p_end),
 'expenses',coalesce((select jsonb_agg(jsonb_build_object('id',id,'day',day,'category',category,'cents',cents) order by day,created_at) from mt_private.driver_expenses where driver_id=auth.uid() and day between p_start and p_end and voided_at is null),'[]'::jsonb));
end;$$;
create function public.mt_driver_offer(p_id uuid,p_attempt integer,p_accept boolean) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_offer(p_id,p_attempt,p_accept); $$;
revoke all on function public.mt_driver_offer(uuid,integer,boolean) from public,anon,authenticated;
grant execute on function public.mt_driver_offer(uuid,integer,boolean) to authenticated;
revoke all on function mt_private.mt_driver_offer(uuid,integer,boolean) from public,anon,authenticated;
grant execute on function mt_private.mt_driver_offer(uuid,integer,boolean) to authenticated;
create function public.mt_driver_gps_log(p_id uuid,p_day date,p_miles integer) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_gps_log(p_id,p_day,p_miles); $$;
revoke all on function public.mt_driver_gps_log(uuid,date,integer) from public,anon,authenticated;
grant execute on function public.mt_driver_gps_log(uuid,date,integer) to authenticated;
revoke all on function mt_private.mt_driver_gps_log(uuid,date,integer) from public,anon,authenticated;
grant execute on function mt_private.mt_driver_gps_log(uuid,date,integer) to authenticated;
create function public.mt_driver_gps_void(p_id uuid) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_gps_void(p_id); $$;
revoke all on function public.mt_driver_gps_void(uuid) from public,anon,authenticated;
grant execute on function public.mt_driver_gps_void(uuid) to authenticated;
revoke all on function mt_private.mt_driver_gps_void(uuid) from public,anon,authenticated;
grant execute on function mt_private.mt_driver_gps_void(uuid) to authenticated;
create or replace function mt_private.mt_driver_save_batch(p_ids uuid[]) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_ids is null or cardinality(p_ids)>3 or cardinality(p_ids)<>(select count(distinct x) from unnest(p_ids) x) then raise exception 'Choose up to three unique orders';end if;
 if exists(select 1 from unnest(p_ids) x where not exists(select 1 from public.mi_tierra_deliveries d where d.order_id=x and d.status in ('assigned','picked_up') and d.attempt>0 and d.driver_accepted_attempt=d.attempt)) then raise exception 'Only active assigned orders can be batched';end if;
 insert into mt_private.driver_batch(driver_id,order_ids) values(auth.uid(),p_ids) on conflict(driver_id) do update set order_ids=excluded.order_ids;
 return true;
end;$$;
