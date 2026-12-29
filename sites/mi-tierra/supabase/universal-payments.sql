-- Provider-neutral merchant-owned payment confirmation. Apply after network-operations.
-- No provider keys, checkout URLs, card information or money movement.
begin;
lock table public.mi_tierra_deliveries in share row exclusive mode;
do $$ begin
 if exists(select 1 from public.mi_tierra_deliveries where status in ('new','accepted','ready','assigned','picked_up','failed','returned')) then
  raise exception 'Finish or cancel active deliveries before installing payment gate';
 end if;
end; $$;
alter table public.mi_tierra_deliveries
 add column payment_status text not null default 'awaiting' check(payment_status in ('awaiting','link_sent','confirmed','legacy_unverified')),
 add column payment_provider text,
 add column payment_reference text,
 add column payment_total_cents integer,
 add column payment_delivery_cents integer,
 add column payment_confirmed_at timestamptz,
 add column payment_confirmed_by uuid;
update public.mi_tierra_deliveries set payment_status='legacy_unverified';
alter table public.mi_tierra_deliveries add constraint hoc_payment_confirmation_shape check (
 (payment_status='confirmed' and payment_provider is not null and payment_reference is not null and payment_total_cents is not null
  and payment_total_cents>0 and payment_delivery_cents is not null and payment_delivery_cents=driver_fee_cents+hoc_fee_cents
  and payment_confirmed_at is not null and payment_confirmed_by is not null)
 or (payment_status<>'confirmed' and payment_provider is null and payment_reference is null and payment_total_cents is null
  and payment_delivery_cents is null and payment_confirmed_at is null and payment_confirmed_by is null)
);
-- A non-PII receipt key survives the normal customer-record purge, preventing replay.
create table mt_private.hoc_payment_receipts(
 merchant_id text not null references mt_private.hoc_merchants(slug),
 provider text not null,
 reference_hash text not null,
 order_id uuid not null unique,
 confirmed_at timestamptz not null default now(),
 primary key(merchant_id,provider,reference_hash)
);
alter table mt_private.hoc_payment_receipts enable row level security;
revoke all on mt_private.hoc_payment_receipts from public,anon,authenticated,service_role;
-- Lock the delivery row before access/transition checks; the dispatch trigger
-- sees the same serialized record. A verified reference is not a gateway payout.
create function mt_private.hoc_payment_action(p_id uuid,p_action text,p_provider text default null,p_reference text default null,p_total_cents integer default null,p_delivery_cents integer default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries; o public.mi_tierra_orders; provider text:=lower(trim(coalesce(p_provider,''))); ref text:=trim(coalesce(p_reference,''));
begin
 select * into d from public.mi_tierra_deliveries where order_id=p_id and exists(select 1 from public.mi_tierra_orders x where x.id=p_id and mt_private.hoc_staff_for(x.merchant_id)) for update;
 if not found then raise exception 'Payment action unavailable' using errcode='42501';end if;
 select * into strict o from public.mi_tierra_orders where id=p_id;
 if not mt_private.hoc_staff_for(o.merchant_id) then raise exception 'Payment action unavailable' using errcode='42501';end if;
 -- Exact retries return the recorded state, never change the receipt or create another.
 if d.payment_status='confirmed' and p_action='confirm' and d.payment_provider=provider and d.payment_reference=ref
    and d.payment_total_cents=p_total_cents and d.payment_delivery_cents=p_delivery_cents then
  return jsonb_build_object('payment_status','confirmed');
 end if;
 if d.status not in ('new','accepted','ready') or d.payment_status not in ('awaiting','link_sent') then
  raise exception 'Payment action unavailable';
 end if;
 if p_action='link_sent' then
  if p_provider is not null or p_reference is not null or p_total_cents is not null or p_delivery_cents is not null then raise exception 'Unexpected receipt data';end if;
  if d.payment_status='awaiting' then
   update public.mi_tierra_deliveries set payment_status='link_sent',
     events=events||jsonb_build_array(jsonb_build_object('event','payment_link_sent','at',now(),'actor',auth.uid(),'attempt',d.attempt)) where order_id=p_id;
  end if;
  return jsonb_build_object('payment_status','link_sent');
 end if;
 if p_action is distinct from 'confirm' or provider not in ('square','clover','toast','shopify','stripe','other-pos','other-merchant-processor')
   or ref !~ '^[A-Za-z0-9][A-Za-z0-9 ._:#-]{0,79}$' or ref ~ '^[0-9 -]{13,23}$'
   or p_total_cents is null or p_total_cents<o.subtotal_cents+d.driver_fee_cents+d.hoc_fee_cents or p_total_cents>2000000
   or p_delivery_cents is distinct from d.driver_fee_cents+d.hoc_fee_cents then
  raise exception 'Verify receipt and exact delivery fee before confirmation';
 end if;
 insert into mt_private.hoc_payment_receipts(merchant_id,provider,reference_hash,order_id)
 values(o.merchant_id,provider,encode(sha256(convert_to(lower(ref),'UTF8')),'hex'),p_id);
 update public.mi_tierra_deliveries set payment_status='confirmed',payment_provider=provider,payment_reference=ref,
   payment_total_cents=p_total_cents,payment_delivery_cents=p_delivery_cents,payment_confirmed_at=now(),payment_confirmed_by=auth.uid(),
   events=events||jsonb_build_array(jsonb_build_object('event','payment_confirmed','at',now(),'actor',auth.uid(),'attempt',d.attempt))
 where order_id=p_id;
 return jsonb_build_object('payment_status','confirmed');
end;$$;
create function public.hoc_payment_action(p_id uuid,p_action text,p_provider text default null,p_reference text default null,p_total_cents integer default null,p_delivery_cents integer default null) returns jsonb
language sql security invoker set search_path='' as $$ select mt_private.hoc_payment_action(p_id,p_action,p_provider,p_reference,p_total_cents,p_delivery_cents); $$;
revoke all on function public.hoc_payment_action(uuid,text,text,text,integer,integer),mt_private.hoc_payment_action(uuid,text,text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.hoc_payment_action(uuid,text,text,text,integer,integer),mt_private.hoc_payment_action(uuid,text,text,text,integer,integer) to authenticated;
-- Independent gate cannot be bypassed via old tablet UI, RPC, redispatch or driver offers.
create function mt_private.hoc_require_paid_delivery() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status in ('ready','assigned','picked_up','handed_off') and (tg_op='INSERT' or new.status is distinct from old.status)
    and (new.payment_status is distinct from 'confirmed' or not exists(select 1 from mt_private.hoc_payment_receipts r where r.order_id=new.order_id)) then raise exception 'Merchant payment confirmation required' using errcode='42501';end if;
 return new;
end;$$;
revoke all on function mt_private.hoc_require_paid_delivery() from public,anon,authenticated,service_role;
create trigger hoc_require_paid_delivery before insert or update of status on public.mi_tierra_deliveries for each row execute function mt_private.hoc_require_paid_delivery();

-- New external intake creates a pending request, never represents payment as verified.
-- Preserve the old paid-only RPC for stale clients, but the new dispatch gate still applies.
create function mt_private.hoc_external_request_impl(p_merchant text,p_actor uuid,p_order jsonb,p_delivery jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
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
   if o.request_id<>rid or o.customer_name is distinct from p_order->>'customer_name' or o.customer_phone is distinct from p_order->>'customer_phone' or o.pickup_time is distinct from (p_order->>'pickup_time')::timestamptz or o.subtotal_cents is distinct from (p_order->>'subtotal_cents')::integer or d.address is distinct from p_delivery->>'address' or d.city is distinct from p_delivery->>'city' or d.zip is distinct from p_delivery->>'zip' or d.notes is distinct from p_delivery->>'notes' or d.distance_meters is distinct from (p_delivery->>'distance_meters')::integer or d.pickup_address is distinct from p_delivery->>'pickup_address' or d.driver_fee_cents is distinct from (p_delivery->>'driver_fee_cents')::integer then raise exception 'External reference conflict';end if;
   return jsonb_build_object('order_number',o.order_number,'id',o.id);
 end if;
 if exists(select 1 from mt_private.hoc_external_keys where merchant_id=p_merchant and reference_hash=encode(sha256(convert_to(ref,'UTF8')),'hex')) then raise exception 'External reference already archived';end if;
 insert into public.mi_tierra_orders(request_id,merchant_id,external_ref,customer_name,customer_phone,pickup_time,order_items,subtotal_cents)
 values(rid,p_merchant,ref,p_order->>'customer_name',p_order->>'customer_phone',(p_order->>'pickup_time')::timestamptz,jsonb_build_array(jsonb_build_object('id','external','name','Merchant order','qty',1)),(p_order->>'subtotal_cents')::integer) returning * into o;
 insert into public.mi_tierra_deliveries(order_id,address,city,state,zip,notes,distance_meters,driver_fee_cents,hoc_fee_cents,events)
 values(o.id,p_delivery->>'address',p_delivery->>'city','IN',p_delivery->>'zip',p_delivery->>'notes',(p_delivery->>'distance_meters')::integer,(p_delivery->>'driver_fee_cents')::integer,(p_delivery->>'hoc_fee_cents')::integer,jsonb_build_array(jsonb_build_object('event','new','at',now(),'attempt',0,'actor',p_actor)));
 insert into mt_private.hoc_external_keys values(p_merchant,encode(sha256(convert_to(ref,'UTF8')),'hex'),o.id);
 return jsonb_build_object('order_number',o.order_number,'id',o.id);
end;$$;
create function public.hoc_external_request(p_merchant text,p_actor uuid,p_order jsonb,p_delivery jsonb) returns jsonb language sql security invoker set search_path='' as $$
 select mt_private.hoc_external_request_impl(p_merchant,p_actor,p_order,p_delivery);
$$;
revoke all on function public.hoc_external_request(text,uuid,jsonb,jsonb),mt_private.hoc_external_request_impl(text,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.hoc_external_request(text,uuid,jsonb,jsonb),mt_private.hoc_external_request_impl(text,uuid,jsonb,jsonb) to service_role;
commit;
