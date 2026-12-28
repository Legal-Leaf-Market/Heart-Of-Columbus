-- Mi Tierra only. No real delivery is enabled by this migration.
-- Jake's account must be created/confirmed through Supabase Auth.
create table mt_private.driver_invited (
 email text primary key check(email='jake@heartofcolumbus.shop')
);
alter table mt_private.driver_invited enable row level security;
revoke all on mt_private.driver_invited from public,anon,authenticated;
create policy mt_driver_invited_no_direct_read on mt_private.driver_invited for select to authenticated using(false);
insert into mt_private.driver_invited values ('jake@heartofcolumbus.shop');
create function mt_private.mt_is_driver() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u join mt_private.driver_invited d on lower(u.email)=d.email where u.id=auth.uid() and u.email_confirmed_at is not null);
$$;
revoke all on function mt_private.mt_is_driver() from public,anon;
grant execute on function mt_private.mt_is_driver() to authenticated;
create function public.mt_is_driver() returns boolean language sql stable security invoker set search_path='' as $$ select mt_private.mt_is_driver(); $$;
revoke all on function public.mt_is_driver() from public,anon;
grant execute on function public.mt_is_driver() to authenticated;
create table public.mi_tierra_deliveries (
 order_id uuid primary key references public.mi_tierra_orders(id) on delete cascade,
 address text not null check(char_length(address) between 6 and 160),
 city text not null check(char_length(city) between 2 and 60),
 state text not null check(state='IN'),
 zip text not null check(zip ~ '^[0-9]{5}$'),
 notes text check(char_length(notes)<=160),
 distance_meters integer not null check(distance_meters between 0 and 12070),
 driver_fee_cents integer not null check(driver_fee_cents=500+round(500.0*distance_meters/12070)::integer),
 hoc_fee_cents integer not null check(hoc_fee_cents=100),
 status text not null default 'new' check(status in ('new','accepted','ready','assigned','picked_up','handed_off','failed','returned','cancelled')),
 attempt integer not null default 0 check(attempt>=0),
 events jsonb not null default '[]'::jsonb check(jsonb_typeof(events)='array'),
 updated_at timestamptz not null default now()
);
alter table public.mi_tierra_deliveries enable row level security;
revoke all on public.mi_tierra_deliveries from public,anon,authenticated;
grant select on public.mi_tierra_deliveries to authenticated;
grant select,insert on public.mi_tierra_deliveries to service_role;
create policy mt_delivery_staff_read on public.mi_tierra_deliveries for select to authenticated using((select mt_private.mt_is_staff()));
-- Service only: order and job creation are atomic, and the route-verified quote is saved separately.
create function public.mt_place_delivery(p_order jsonb,p_delivery jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare existing uuid; result jsonb; rid uuid:=(p_order->>'request_id')::uuid; phone text:=p_order->>'customer_phone';
begin
 perform pg_advisory_xact_lock(hashtext(phone));
 select id into existing from public.mi_tierra_orders where request_id=rid;
 if found then
   if not exists(select 1 from public.mi_tierra_orders o join public.mi_tierra_deliveries d on d.order_id=o.id where o.id=existing and o.customer_phone=phone and d.address=p_delivery->>'address' and d.city=p_delivery->>'city' and d.zip=p_delivery->>'zip' and d.driver_fee_cents=(p_delivery->>'driver_fee_cents')::integer) then raise exception 'request ID conflict';end if;
 end if;
 result:=public.mt_place_order(p_order);
 if existing is null then
  select id into existing from public.mi_tierra_orders where request_id=rid;
  insert into public.mi_tierra_deliveries(order_id,address,city,state,zip,notes,distance_meters,driver_fee_cents,hoc_fee_cents,events)
  values(existing,p_delivery->>'address',p_delivery->>'city',p_delivery->>'state',p_delivery->>'zip',p_delivery->>'notes',(p_delivery->>'distance_meters')::integer,(p_delivery->>'driver_fee_cents')::integer,(p_delivery->>'hoc_fee_cents')::integer,jsonb_build_array(jsonb_build_object('event','new','at',now(),'attempt',0)));
 end if;
 return result;
end;$$;
revoke all on function public.mt_place_delivery(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.mt_place_delivery(jsonb,jsonb) to service_role;
-- Prevent the old pickup status path from bypassing custody state.
create function mt_private.mt_delivery_order_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare d text;
begin
 select status into d from public.mi_tierra_deliveries where order_id=new.id;
 if found and ((new.status='completed' and d<>'handed_off') or (new.status='cancelled' and d<>'cancelled') or (new.status='accepted' and d='new')) then raise exception 'Use delivery workflow';end if;
 return new;
end;$$;
revoke all on function mt_private.mt_delivery_order_guard() from public,anon,authenticated;
create trigger mt_delivery_order_guard before update of status on public.mi_tierra_orders for each row execute function mt_private.mt_delivery_order_guard();
-- Staff and Jake have distinct action rights; server serializes competing mutations.
create function mt_private.mt_delivery_action(p_id uuid,p_event text,p_attempt integer,p_reason text default null,p_confirm boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries; allowed boolean:=false; next_state text; next_attempt integer;
begin
 if not (mt_private.mt_is_staff() or mt_private.mt_is_driver()) then raise exception 'Not authorized' using errcode='42501';end if;
 select * into d from public.mi_tierra_deliveries where order_id=p_id for update;
 if not found or d.attempt<>p_attempt then raise exception 'Delivery attempt changed';end if;
 if mt_private.mt_is_staff() then
  allowed:=case p_event when 'accepted' then d.status='new' when 'ready' then d.status='accepted' when 'assigned' then d.status='ready' when 'returned' then d.status='failed' and p_confirm when 'rescheduled' then d.status='returned' when 'cancelled' then d.status in ('new','accepted','ready','assigned','returned') and p_confirm else false end;
 end if;
 if mt_private.mt_is_driver() then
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
revoke all on function mt_private.mt_delivery_action(uuid,text,integer,text,boolean) from public,anon;
grant execute on function mt_private.mt_delivery_action(uuid,text,integer,text,boolean) to authenticated;
create function public.mt_delivery_action(p_id uuid,p_event text,p_attempt integer,p_reason text default null,p_confirm boolean default false) returns jsonb language sql security invoker set search_path='' as $$ select mt_private.mt_delivery_action(p_id,p_event,p_attempt,p_reason,p_confirm); $$;
revoke all on function public.mt_delivery_action(uuid,text,integer,text,boolean) from public,anon;
grant execute on function public.mt_delivery_action(uuid,text,integer,text,boolean) to authenticated;
-- The assigned sole driver receives necessary contact and destination details only while on an active delivery.
create function mt_private.mt_driver_jobs() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'order_number',o.order_number,'customer_name',o.customer_name,'customer_phone',o.customer_phone,'pickup_time',o.pickup_time,'order_items',o.order_items,'subtotal_cents',o.subtotal_cents,'delivery',jsonb_build_object('address',d.address,'city',d.city,'state',d.state,'zip',d.zip,'notes',d.notes,'distance_meters',d.distance_meters,'driver_fee_cents',d.driver_fee_cents,'hoc_fee_cents',d.hoc_fee_cents,'status',d.status,'attempt',d.attempt)) order by o.pickup_time) from public.mi_tierra_deliveries d join public.mi_tierra_orders o on o.id=d.order_id where d.status in ('assigned','picked_up','failed') and d.attempt>0),'[]'::jsonb);
end;$$;
revoke all on function mt_private.mt_driver_jobs() from public,anon;
grant execute on function mt_private.mt_driver_jobs() to authenticated;
create function public.mt_driver_jobs() returns jsonb language sql stable security invoker set search_path='' as $$ select mt_private.mt_driver_jobs(); $$;
revoke all on function public.mt_driver_jobs() from public,anon;
grant execute on function public.mt_driver_jobs() to authenticated;
