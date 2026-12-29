-- Lets one merchant's tablet use the approved price rule v2. Apply after driver-tips.sql.
-- NOT APPROVED FOR PRODUCTION. Every merchant stays on v1 until an operator changes its row, so
-- applying this file changes no price. There is no new formula: hoc-pricing.sql still decides the fee.
begin;
lock table public.mi_tierra_deliveries in share row exclusive mode;
alter table mt_private.hoc_merchants add column price_version text not null default 'v1' check(price_version in ('v1','v2'));

-- An order from a merchant tablet must use that merchant's own rule, whichever function inserts it.
-- Distances over 7.5 miles are the scheduled tier, which stays closed here.
create function mt_private.hoc_external_price() returns trigger language plpgsql security definer set search_path='' as $$
declare v text;
begin
 select m.price_version into v from public.mi_tierra_orders o join mt_private.hoc_merchants m on m.slug=o.merchant_id where o.id=new.order_id and o.external_ref is not null;
 if not found then return new;end if;
 if new.price_version is distinct from v then raise exception 'Price rule changed; get a new quote';end if;
 if new.distance_meters>12070 then raise exception 'Scheduled delivery is closed';end if;
 return new;
end;$$;
revoke all on function mt_private.hoc_external_price() from public,anon,authenticated,service_role;
create trigger hoc_external_price before insert on public.mi_tierra_deliveries for each row execute function mt_private.hoc_external_price();

-- The version from network-availability.sql with price_version added and nothing else changed.
create or replace function mt_private.hoc_merchant_config(p_merchant text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m mt_private.hoc_merchants;
begin
 if not mt_private.hoc_staff_for(p_merchant) then raise exception 'Merchant only' using errcode='42501';end if;
 select * into strict m from mt_private.hoc_merchants where slug=p_merchant;
 return jsonb_build_object('merchant_id',m.slug,'name',m.name,'pickup_address',m.pickup_address,'intake_enabled',m.intake_enabled,'price_version',m.price_version,'driver_online',mt_private.hoc_driver_available());
end;$$;

-- The version from universal-payments.sql, now saving and comparing price_version.
create or replace function mt_private.hoc_external_request_impl(p_merchant text,p_actor uuid,p_order jsonb,p_delivery jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.mi_tierra_orders; ref text:=trim(p_order->>'external_ref'); rid uuid:=(p_order->>'request_id')::uuid; d public.mi_tierra_deliveries;
begin
 if p_merchant='mi-tierra' or not exists(select 1 from mt_private.hoc_merchants m join mt_private.hoc_merchant_staff s on s.merchant_id=m.slug join auth.users u on u.id=s.user_id where m.slug=p_merchant and m.intake_enabled and u.id=p_actor and u.email_confirmed_at is not null) then raise exception 'Merchant intake disabled or unauthorized' using errcode='42501';end if;
 perform 1 from mt_private.hoc_merchants where slug=p_merchant and intake_enabled and pickup_address=p_delivery->>'pickup_address' for share;
 if not found then raise exception 'Pickup origin changed';end if;
 if ref is null or char_length(ref) not between 1 and 80 or rid is null then raise exception 'External order reference required';end if;
 perform pg_advisory_xact_lock(hashtext(p_merchant||':'||ref));
 select * into o from public.mi_tierra_orders where merchant_id=p_merchant and external_ref=ref;
 if found then
   select * into strict d from public.mi_tierra_deliveries where order_id=o.id;
   if o.request_id<>rid or o.customer_name is distinct from p_order->>'customer_name' or o.customer_phone is distinct from p_order->>'customer_phone' or o.pickup_time is distinct from (p_order->>'pickup_time')::timestamptz or o.subtotal_cents is distinct from (p_order->>'subtotal_cents')::integer or d.address is distinct from p_delivery->>'address' or d.city is distinct from p_delivery->>'city' or d.zip is distinct from p_delivery->>'zip' or d.notes is distinct from p_delivery->>'notes' or d.distance_meters is distinct from (p_delivery->>'distance_meters')::integer or d.pickup_address is distinct from p_delivery->>'pickup_address' or d.driver_fee_cents is distinct from (p_delivery->>'driver_fee_cents')::integer or d.price_version is distinct from coalesce(p_delivery->>'price_version','v1') then raise exception 'External reference conflict';end if;
   return jsonb_build_object('order_number',o.order_number,'id',o.id);
 end if;
 if exists(select 1 from mt_private.hoc_external_keys where merchant_id=p_merchant and reference_hash=encode(sha256(convert_to(ref,'UTF8')),'hex')) then raise exception 'External reference already archived';end if;
 insert into public.mi_tierra_orders(request_id,merchant_id,external_ref,customer_name,customer_phone,pickup_time,order_items,subtotal_cents)
 values(rid,p_merchant,ref,p_order->>'customer_name',p_order->>'customer_phone',(p_order->>'pickup_time')::timestamptz,jsonb_build_array(jsonb_build_object('id','external','name','Merchant order','qty',1)),(p_order->>'subtotal_cents')::integer) returning * into o;
 insert into public.mi_tierra_deliveries(order_id,address,city,state,zip,notes,distance_meters,driver_fee_cents,hoc_fee_cents,price_version,events)
 values(o.id,p_delivery->>'address',p_delivery->>'city','IN',p_delivery->>'zip',p_delivery->>'notes',(p_delivery->>'distance_meters')::integer,(p_delivery->>'driver_fee_cents')::integer,(p_delivery->>'hoc_fee_cents')::integer,coalesce(p_delivery->>'price_version','v1'),jsonb_build_array(jsonb_build_object('event','new','at',now(),'attempt',0,'actor',p_actor)));
 insert into mt_private.hoc_external_keys values(p_merchant,encode(sha256(convert_to(ref,'UTF8')),'hex'),o.id);
 return jsonb_build_object('order_number',o.order_number,'id',o.id);
end;$$;
commit;
