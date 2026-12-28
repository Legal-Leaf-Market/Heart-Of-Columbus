-- Dedicated tables for Mi Tierra. Do not point this site at Jill's orders.
-- Apply only after business approval, then create and allowlist staff.
create extension if not exists pgcrypto;
create table if not exists public.mi_tierra_orders (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null unique,
 order_number bigint generated always as identity,
 created_at timestamptz not null default now(),
 customer_name text not null check (char_length(customer_name) between 2 and 80),
 customer_phone text not null check (customer_phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
 pickup_time timestamptz not null,
 order_items jsonb not null check (jsonb_typeof(order_items)='array' and jsonb_array_length(order_items) between 1 and 25),
 subtotal_cents integer not null check (subtotal_cents>0),
 onion boolean not null default true,
 special_notes text check (char_length(special_notes)<=300),
 status text not null default 'pending' check(status in ('pending','accepted','cancelled','completed')),
 status_changed_at timestamptz,
 status_changed_by uuid references auth.users(id) on delete set null,
 cancel_confirmed_by text
);
create index if not exists mt_orders_status_idx on public.mi_tierra_orders(status,pickup_time);
create index if not exists mt_orders_phone_idx on public.mi_tierra_orders(customer_phone,status);
create table if not exists public.mi_tierra_staff(user_id uuid primary key references auth.users(id) on delete cascade,name text not null);
alter table public.mi_tierra_orders enable row level security;
alter table public.mi_tierra_staff enable row level security;
revoke all on public.mi_tierra_orders,public.mi_tierra_staff from anon,authenticated;
create or replace function public.mt_is_staff() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.mi_tierra_staff where user_id=auth.uid());
$$;
revoke all on function public.mt_is_staff() from public,anon;
grant execute on function public.mt_is_staff() to authenticated;
grant select on public.mi_tierra_orders to authenticated;
drop policy if exists mt_staff_read on public.mi_tierra_orders;
create policy mt_staff_read on public.mi_tierra_orders for select to authenticated using(public.mt_is_staff());
-- The service-only order RPC is atomic and idempotent. No anonymous INSERT policy.
create or replace function public.mt_place_order(p_order jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.mi_tierra_orders; phone text:=p_order->>'customer_phone'; rid uuid:=(p_order->>'request_id')::uuid;
begin
 perform pg_advisory_xact_lock(hashtext(phone));
 select * into r from public.mi_tierra_orders where request_id=rid;
 if found then
   if r.customer_phone<>phone then raise exception 'invalid order'; end if;
   return jsonb_build_object('order_number',r.order_number,'pickup_time',r.pickup_time);
 end if;
 if (select count(*) from public.mi_tierra_orders where customer_phone=phone and status='pending')>=3 then raise exception 'too many pending orders';end if;
 insert into public.mi_tierra_orders(request_id,customer_name,customer_phone,pickup_time,order_items,subtotal_cents,onion,special_notes)
 values(rid,p_order->>'customer_name',phone,(p_order->>'pickup_time')::timestamptz,p_order->'order_items',(p_order->>'subtotal_cents')::integer,coalesce((p_order->>'onion')::boolean,true),p_order->>'special_notes')
 returning * into r;
 return jsonb_build_object('order_number',r.order_number,'pickup_time',r.pickup_time);
end;
$$;
revoke all on function public.mt_place_order(jsonb) from public,anon,authenticated;
grant execute on function public.mt_place_order(jsonb) to service_role;
-- No direct staff updates: enforce transitions and cancellation audit.
create or replace function public.mt_update_status(p_id uuid,p_status text,p_staff_name text default '') returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.mi_tierra_orders;
begin
 if not public.mt_is_staff() then raise exception 'staff only' using errcode='42501';end if;
 if p_status='cancelled' and (char_length(trim(coalesce(p_staff_name,''))) not between 2 and 60) then raise exception 'staff confirmation required';end if;
 update public.mi_tierra_orders set status=p_status,status_changed_at=now(),status_changed_by=auth.uid(),
 cancel_confirmed_by=case when p_status='cancelled' then trim(p_staff_name) else null end
 where id=p_id and ((status='pending' and p_status in ('accepted','cancelled')) or (status='accepted' and p_status in ('completed','cancelled')))
 returning * into r;
 if not found then raise exception 'invalid status transition';end if;
 return jsonb_build_object('id',r.id,'status',r.status);
end;
$$;
revoke all on function public.mt_update_status(uuid,text,text) from public,anon;
grant execute on function public.mt_update_status(uuid,text,text) to authenticated;
-- Schedule daily after activation. No access to customer records after 30 days.
create or replace function public.mt_purge_orders() returns integer language sql security definer set search_path='' as $$
 with gone as (delete from public.mi_tierra_orders where created_at<now()-interval '30 days' returning 1) select count(*)::integer from gone;
$$;
revoke all on function public.mt_purge_orders() from public,anon,authenticated;
-- Add staff after creating a Supabase Auth user:
-- insert into public.mi_tierra_staff(user_id,name) select id,'Counter tablet' from auth.users where email='OWNER-APPROVED-EMAIL' on conflict do nothing;
