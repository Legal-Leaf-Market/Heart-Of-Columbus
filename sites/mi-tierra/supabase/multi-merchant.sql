-- Additive network migration. Apply AFTER driver-mobile.sql, on a disposable clone first.
-- Existing Mi Tierra API/table names remain for compatibility. No merchant is activated here.
begin;
create table mt_private.hoc_merchants (
 slug text primary key check(slug ~ '^[a-z0-9-]+$'),
 name text not null,
 pickup_address text,
 intake_enabled boolean not null default false,
 check(not intake_enabled or pickup_address is not null)
);
insert into mt_private.hoc_merchants(slug,name,pickup_address) values
 ('mi-tierra','Mi Tierra','Mi Tierra, 1461 Central Ave, Columbus, IN 47201'),
 ('cookie-paradise','Cookie Paradise',null),
 ('apna-kitchen','Apna Kitchen',null),
 ('zwanzigz-pizza-and-brewing','ZwanzigZ Pizza & Brewing','ZwanzigZ Pizza, 1038 Lafayette Avenue, Columbus, IN'),
 ('winnie-mochi-donut','Winnie Mochi Donut','710 Creekview Dr, Columbus, IN');
create table mt_private.hoc_merchant_staff (
 merchant_id text not null references mt_private.hoc_merchants(slug),
 user_id uuid not null references auth.users(id) on delete cascade,
 primary key(merchant_id,user_id)
);
alter table mt_private.hoc_merchants enable row level security;
alter table mt_private.hoc_merchant_staff enable row level security;
revoke all on mt_private.hoc_merchants,mt_private.hoc_merchant_staff from public,anon,authenticated;
alter table public.mi_tierra_orders add column merchant_id text not null default 'mi-tierra' references mt_private.hoc_merchants(slug);
alter table public.mi_tierra_orders add column external_ref text;
create table mt_private.hoc_external_keys (
 merchant_id text not null references mt_private.hoc_merchants(slug),
 reference_hash text not null, order_id uuid not null unique,
 primary key(merchant_id,reference_hash)
);
alter table mt_private.hoc_external_keys enable row level security;
revoke all on mt_private.hoc_external_keys from public,anon,authenticated;
create unique index hoc_external_ref on public.mi_tierra_orders(merchant_id,external_ref) where external_ref is not null;
create index hoc_merchant_orders on public.mi_tierra_orders(merchant_id,status,pickup_time);
-- Freeze the verified pickup address per delivery so later merchant profile edits cannot reroute active custody.
alter table public.mi_tierra_deliveries add column pickup_address text;
update public.mi_tierra_deliveries d set pickup_address=m.pickup_address
 from public.mi_tierra_orders o join mt_private.hoc_merchants m on m.slug=o.merchant_id where o.id=d.order_id;
alter table public.mi_tierra_deliveries alter column pickup_address set not null;
create function mt_private.hoc_delivery_origin() returns trigger language plpgsql security definer set search_path='' as $$
begin
 select m.pickup_address into new.pickup_address from public.mi_tierra_orders o join mt_private.hoc_merchants m on m.slug=o.merchant_id where o.id=new.order_id;
 if new.pickup_address is null then raise exception 'Merchant pickup origin missing';end if;
 return new;
end;$$;
create trigger hoc_delivery_origin before insert on public.mi_tierra_deliveries for each row execute function mt_private.hoc_delivery_origin();
revoke all on function mt_private.hoc_delivery_origin() from public,anon,authenticated;
alter table mt_private.driver_earnings add column merchant_id text not null default 'mi-tierra' references mt_private.hoc_merchants(slug);
create index hoc_earnings_merchant_day on mt_private.driver_earnings(merchant_id,day);
-- No direct table grants to merchants except already-RLS-protected order reads.
create function mt_private.hoc_staff_for(p_merchant text) returns boolean language sql stable security definer set search_path='' as $$
 select case when p_merchant='mi-tierra' then mt_private.mt_is_staff() else exists(
 select 1 from mt_private.hoc_merchant_staff s join auth.users u on u.id=s.user_id
 where s.merchant_id=p_merchant and s.user_id=auth.uid() and u.email_confirmed_at is not null) end;
$$;
revoke all on function mt_private.hoc_staff_for(text) from public,anon,authenticated;
grant execute on function mt_private.hoc_staff_for(text) to authenticated;
create function public.hoc_staff_for(p_merchant text) returns boolean language sql stable security invoker set search_path='' as $$ select mt_private.hoc_staff_for(p_merchant); $$;
revoke all on function public.hoc_staff_for(text) from public,anon,authenticated;
grant execute on function public.hoc_staff_for(text) to authenticated;
drop policy mt_staff_read on public.mi_tierra_orders;
create policy mt_staff_read on public.mi_tierra_orders for select to authenticated using(mt_private.hoc_staff_for(merchant_id));
drop policy mt_delivery_staff_read on public.mi_tierra_deliveries;
create policy mt_delivery_staff_read on public.mi_tierra_deliveries for select to authenticated using(exists(
 select 1 from public.mi_tierra_orders o where o.id=order_id and mt_private.hoc_staff_for(o.merchant_id)));
-- Existing pickup mutation remains strictly Mi Tierra.
create or replace function mt_private.mt_update_status(p_id uuid,p_status text,p_staff_name text default '') returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.mi_tierra_orders;
begin
 if not public.mt_is_staff() then raise exception 'staff only' using errcode='42501';end if;
 if p_status='cancelled' and (char_length(trim(coalesce(p_staff_name,''))) not between 2 and 60) then raise exception 'staff confirmation required';end if;
 update public.mi_tierra_orders set status=p_status,status_changed_at=now(),status_changed_by=auth.uid(),
 cancel_confirmed_by=case when p_status='cancelled' then trim(p_staff_name) else null end
 where id=p_id and merchant_id='mi-tierra' and ((status='pending' and p_status in ('accepted','cancelled')) or (status='accepted' and p_status in ('completed','cancelled')))
 returning * into r;
 if not found then raise exception 'invalid status transition';end if;
 return jsonb_build_object('id',r.id,'status',r.status);
end;
$$;
create or replace function public.mt_place_order(p_order jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.mi_tierra_orders; phone text:=p_order->>'customer_phone'; rid uuid:=(p_order->>'request_id')::uuid;
begin
 perform pg_advisory_xact_lock(hashtext(phone));
 select * into r from public.mi_tierra_orders where request_id=rid and merchant_id='mi-tierra';
 if found then
   if r.customer_phone<>phone then raise exception 'invalid order'; end if;
   return jsonb_build_object('order_number',r.order_number,'pickup_time',r.pickup_time);
 end if;
 if (select count(*) from public.mi_tierra_orders where merchant_id='mi-tierra' and customer_phone=phone and status='pending')>=3 then raise exception 'too many pending orders';end if;
 insert into public.mi_tierra_orders(request_id,customer_name,customer_phone,pickup_time,order_items,subtotal_cents,onion,special_notes)
 values(rid,p_order->>'customer_name',phone,(p_order->>'pickup_time')::timestamptz,p_order->'order_items',(p_order->>'subtotal_cents')::integer,coalesce((p_order->>'onion')::boolean,true),p_order->>'special_notes')
 returning * into r;
 return jsonb_build_object('order_number',r.order_number,'pickup_time',r.pickup_time);
end;
$$;
create or replace function public.mt_place_delivery(p_order jsonb,p_delivery jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare existing uuid; result jsonb; rid uuid:=(p_order->>'request_id')::uuid; phone text:=p_order->>'customer_phone';
begin
 perform pg_advisory_xact_lock(hashtext(phone));
 select id into existing from public.mi_tierra_orders where request_id=rid and merchant_id='mi-tierra';
 if found then
   if not exists(select 1 from public.mi_tierra_orders o join public.mi_tierra_deliveries d on d.order_id=o.id where o.id=existing and o.customer_phone=phone and d.address=p_delivery->>'address' and d.city=p_delivery->>'city' and d.zip=p_delivery->>'zip' and d.driver_fee_cents=(p_delivery->>'driver_fee_cents')::integer) then raise exception 'request ID conflict';end if;
 end if;
 result:=public.mt_place_order(p_order);
 if existing is null then
  select id into existing from public.mi_tierra_orders where request_id=rid and merchant_id='mi-tierra';
  insert into public.mi_tierra_deliveries(order_id,address,city,state,zip,notes,distance_meters,driver_fee_cents,hoc_fee_cents,events)
  values(existing,p_delivery->>'address',p_delivery->>'city',p_delivery->>'state',p_delivery->>'zip',p_delivery->>'notes',(p_delivery->>'distance_meters')::integer,(p_delivery->>'driver_fee_cents')::integer,(p_delivery->>'hoc_fee_cents')::integer,jsonb_build_array(jsonb_build_object('event','new','at',now(),'attempt',0)));
 end if;
 return result;
end;$$;
create or replace function mt_private.mt_delivery_action(p_id uuid,p_event text,p_attempt integer,p_reason text default null,p_confirm boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries; allowed boolean:=false; next_state text; next_attempt integer;
begin
 select * into d from public.mi_tierra_deliveries where order_id=p_id and (mt_private.mt_is_driver() or mt_private.hoc_staff_for((select merchant_id from public.mi_tierra_orders where id=p_id))) for update;
 if not found or d.attempt<>p_attempt then raise exception 'Delivery attempt changed';end if;
 if mt_private.hoc_staff_for((select merchant_id from public.mi_tierra_orders where id=p_id)) then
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
create or replace function mt_private.mt_driver_dispatch_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='assigned' and old.status is distinct from new.status and not exists(select 1 from mt_private.driver_presence p join auth.users u on u.id=p.driver_id join mt_private.driver_invited i on lower(u.email)=i.email where u.email_confirmed_at is not null and p.available and p.heartbeat_at>now()-interval '3 minutes') then raise exception 'Jake is offline — do not dispatch';end if;
 if new.status='handed_off' and old.status is distinct from new.status then
  if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
  insert into mt_private.driver_earnings(order_id,driver_id,day,delivered_at,driver_cents,hoc_cents,merchant_id) values(new.order_id,auth.uid(),(now() at time zone 'America/Indiana/Indianapolis')::date,now(),new.driver_fee_cents,new.hoc_fee_cents,(select merchant_id from public.mi_tierra_orders where id=new.order_id)) on conflict(order_id) do nothing;
 end if;
 return new;
end;$$;
create or replace function mt_private.mt_driver_jobs() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'merchant_id',m.slug,'merchant_name',m.name,'pickup_address',d.pickup_address,'order_number',o.order_number,'customer_name',o.customer_name,'customer_phone',o.customer_phone,'pickup_time',o.pickup_time,'order_items',o.order_items,'subtotal_cents',o.subtotal_cents,'delivery',jsonb_build_object('address',d.address,'city',d.city,'state',d.state,'zip',d.zip,'notes',d.notes,'distance_meters',d.distance_meters,'driver_fee_cents',d.driver_fee_cents,'hoc_fee_cents',d.hoc_fee_cents,'status',d.status,'attempt',d.attempt,'driver_accepted',coalesce(d.driver_accepted_attempt=d.attempt,false))) order by o.pickup_time) from public.mi_tierra_deliveries d join public.mi_tierra_orders o on o.id=d.order_id join mt_private.hoc_merchants m on m.slug=o.merchant_id where d.status in ('assigned','picked_up','failed') and d.attempt>0),'[]'::jsonb);
end;$$;
create or replace function mt_private.mt_driver_pnl(p_start date,p_end date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_start is null or p_end is null or p_start>p_end or p_end>today or p_start<today-90 then raise exception 'Invalid report period';end if;
 return jsonb_build_object(
 'merchants',coalesce((select jsonb_agg(to_jsonb(x) order by x.merchant_id) from (select e.merchant_id,m.name,count(*) orders,sum(e.driver_cents) driver_cents,sum(e.hoc_cents) hoc_cents from mt_private.driver_earnings e join mt_private.hoc_merchants m on m.slug=e.merchant_id where e.driver_id=auth.uid() and e.day between p_start and p_end group by e.merchant_id,m.name) x),'[]'::jsonb),
 'earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0),'hoc_cents',coalesce(sum(hoc_cents),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day between p_start and p_end),
 'miles_tenths',(select coalesce(sum(end_tenths-start_tenths),0) from mt_private.driver_mileage where driver_id=auth.uid() and day between p_start and p_end and voided_at is null)+(select coalesce(sum(miles_tenths),0) from mt_private.driver_gps_runs where driver_id=auth.uid() and day between p_start and p_end and voided_at is null),
 'minutes',(select coalesce(sum(minutes),0) from mt_private.driver_hours where driver_id=auth.uid() and day between p_start and p_end),
 'expenses',coalesce((select jsonb_agg(jsonb_build_object('id',id,'day',day,'category',category,'cents',cents) order by day,created_at) from mt_private.driver_expenses where driver_id=auth.uid() and day between p_start and p_end and voided_at is null),'[]'::jsonb));
end;$$;
-- Scoped settings and presence, including owner-approved pickup origin.
create function mt_private.hoc_merchant_config(p_merchant text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m mt_private.hoc_merchants;
begin
 if not mt_private.hoc_staff_for(p_merchant) then raise exception 'Merchant only' using errcode='42501';end if;
 select * into strict m from mt_private.hoc_merchants where slug=p_merchant;
 return jsonb_build_object('merchant_id',m.slug,'name',m.name,'pickup_address',m.pickup_address,'intake_enabled',m.intake_enabled,'driver_online',exists(select 1 from mt_private.driver_presence p join auth.users u on u.id=p.driver_id join mt_private.driver_invited i on lower(u.email)=i.email where u.email_confirmed_at is not null and p.available and p.heartbeat_at>now()-interval '3 minutes'));
end;$$;
create function public.hoc_merchant_config(p_merchant text) returns jsonb language sql stable security invoker set search_path='' as $$ select mt_private.hoc_merchant_config(p_merchant); $$;
revoke all on function mt_private.hoc_merchant_config(text),public.hoc_merchant_config(text) from public,anon,authenticated;
grant execute on function mt_private.hoc_merchant_config(text),public.hoc_merchant_config(text) to authenticated;
-- Service-only intake for orders already paid through the merchant's checkout.
-- The backend must verify the authenticated merchant and independently quote the route.
create function mt_private.hoc_external_delivery_impl(p_merchant text,p_actor uuid,p_order jsonb,p_delivery jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.mi_tierra_orders; ref text:=trim(p_order->>'external_ref'); rid uuid:=(p_order->>'request_id')::uuid; d public.mi_tierra_deliveries;
begin
 if p_merchant='mi-tierra' or not exists(select 1 from mt_private.hoc_merchants m join mt_private.hoc_merchant_staff s on s.merchant_id=m.slug join auth.users u on u.id=s.user_id where m.slug=p_merchant and m.intake_enabled and u.id=p_actor and u.email_confirmed_at is not null) then raise exception 'Merchant intake disabled or unauthorized' using errcode='42501';end if;
 perform 1 from mt_private.hoc_merchants where slug=p_merchant and intake_enabled and pickup_address=p_delivery->>'pickup_address' for share;
 if not found then raise exception 'Pickup origin changed';end if;
 if ref is null or char_length(ref) not between 1 and 80 or rid is null or p_order->>'paid' is distinct from 'true' then raise exception 'Confirmed paid external reference required';end if;
 perform pg_advisory_xact_lock(hashtext(p_merchant||':'||ref));
 select * into o from public.mi_tierra_orders where merchant_id=p_merchant and external_ref=ref;
 if found then
   select * into strict d from public.mi_tierra_deliveries where order_id=o.id;
   if o.request_id<>rid or o.customer_name is distinct from p_order->>'customer_name' or o.customer_phone is distinct from p_order->>'customer_phone' or o.pickup_time is distinct from (p_order->>'pickup_time')::timestamptz or o.subtotal_cents is distinct from (p_order->>'subtotal_cents')::integer or d.address is distinct from p_delivery->>'address' or d.city is distinct from p_delivery->>'city' or d.zip is distinct from p_delivery->>'zip' or d.notes is distinct from p_delivery->>'notes' or d.distance_meters is distinct from (p_delivery->>'distance_meters')::integer or d.pickup_address is distinct from p_delivery->>'pickup_address' or d.driver_fee_cents is distinct from (p_delivery->>'driver_fee_cents')::integer then raise exception 'External reference conflict';end if;
   return jsonb_build_object('order_number',o.order_number,'id',o.id);
 end if;
 if exists(select 1 from mt_private.hoc_external_keys where merchant_id=p_merchant and reference_hash=encode(sha256(convert_to(ref,'UTF8')),'hex')) then raise exception 'External reference already archived';end if;
 insert into public.mi_tierra_orders(request_id,merchant_id,external_ref,customer_name,customer_phone,pickup_time,order_items,subtotal_cents)
 values(rid,p_merchant,ref,p_order->>'customer_name',p_order->>'customer_phone',(p_order->>'pickup_time')::timestamptz,jsonb_build_array(jsonb_build_object('id','external','name','Prepaid merchant order','qty',1)),(p_order->>'subtotal_cents')::integer) returning * into o;
 insert into public.mi_tierra_deliveries(order_id,address,city,state,zip,notes,distance_meters,driver_fee_cents,hoc_fee_cents,events)
 values(o.id,p_delivery->>'address',p_delivery->>'city','IN',p_delivery->>'zip',p_delivery->>'notes',(p_delivery->>'distance_meters')::integer,(p_delivery->>'driver_fee_cents')::integer,(p_delivery->>'hoc_fee_cents')::integer,jsonb_build_array(jsonb_build_object('event','new','at',now(),'attempt',0,'actor',p_actor)));
 insert into mt_private.hoc_external_keys values(p_merchant,encode(sha256(convert_to(ref,'UTF8')),'hex'),o.id);
 return jsonb_build_object('order_number',o.order_number,'id',o.id);
end;$$;
create function public.hoc_external_delivery(p_merchant text,p_actor uuid,p_order jsonb,p_delivery jsonb) returns jsonb language sql security invoker set search_path='' as $$
 select mt_private.hoc_external_delivery_impl(p_merchant,p_actor,p_order,p_delivery);
$$;
grant usage on schema mt_private to service_role;
revoke all on function public.hoc_external_delivery(text,uuid,jsonb,jsonb),mt_private.hoc_external_delivery_impl(text,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.hoc_external_delivery(text,uuid,jsonb,jsonb),mt_private.hoc_external_delivery_impl(text,uuid,jsonb,jsonb) to service_role;
commit;
