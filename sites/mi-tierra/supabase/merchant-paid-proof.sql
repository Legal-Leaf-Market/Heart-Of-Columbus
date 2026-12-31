-- Merchant-owned payment, proved by signed notices instead of a staff member's word.
-- Apply after merchant-price-v2.sql. NOT APPROVED FOR PRODUCTION. Every merchant stays on staff
-- confirmation until an operator changes its row, and real (non-test) payments are locked shut.
-- No provider key, card detail or customer detail is stored, and nothing here moves money.
begin;
lock table public.mi_tierra_deliveries in share row exclusive mode;
alter table mt_private.hoc_merchants add column payment_proof text not null default 'staff' check(payment_proof in ('staff','signed')),
 add constraint hoc_signed_needs_v2 check(payment_proof='staff' or price_version='v2');
-- The check keeps real payments closed. Opening them takes a new, separately approved migration.
create table mt_private.hoc_paid_gate(only_row boolean primary key default true check(only_row),live_enabled boolean not null default false check(not live_enabled));
insert into mt_private.hoc_paid_gate default values;

-- Everything the customer will be asked to pay, frozen before the merchant collects anything.
create table mt_private.hoc_checkouts(
 order_id uuid primary key,
 code text not null unique check(code ~ '^HOC-[0-9A-F]{12}$'),
 merchant_id text not null references mt_private.hoc_merchants(slug),
 external_ref text not null,
 destination_hash text not null,
 distance_meters integer not null check(distance_meters between 0 and 12070),
 food_cents integer not null check(food_cents between 1 and 1000000),
 discount_cents integer not null check(discount_cents between 0 and 1000000),
 tax_cents integer not null check(tax_cents between 0 and 200000),
 driver_fee_cents integer not null,
 hoc_fee_cents integer not null check(hoc_fee_cents=100),
 tip_cents integer not null check(tip_cents between 0 and 20000),
 total_cents integer not null,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 check(coalesce(driver_fee_cents=mt_private.hoc_driver_fee_v2(distance_meters),false)),
 check(total_cents=food_cents+tax_cents+driver_fee_cents+hoc_fee_cents+tip_cents)
);
create table mt_private.hoc_merchant_proofs(
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null unique references mt_private.hoc_checkouts(order_id),
 merchant_id text not null references mt_private.hoc_merchants(slug),
 provider_order_hash text not null,
 test boolean not null,
 paid_at timestamptz not null,
 created_at timestamptz not null default now(),
 unique(merchant_id,provider_order_hash)
);
-- One row per different signed notice. Order numbers are hashed and customer details never arrive.
create table mt_private.hoc_merchant_notices(
 merchant_id text not null references mt_private.hoc_merchants(slug),
 digest text not null check(digest ~ '^[0-9a-f]{64}$'),
 kind text not null check(kind in ('paid','transaction','cancelled','refunded')),
 provider_order_hash text not null,
 code text,
 test boolean not null,
 facts jsonb not null,
 result text not null check(result in ('waiting','confirmed','review','held','recorded')),
 reason text,
 received_at timestamptz not null default now(),
 primary key(merchant_id,digest)
);
create index hoc_merchant_notices_order on mt_private.hoc_merchant_notices(merchant_id,provider_order_hash);
alter table mt_private.hoc_paid_gate enable row level security;alter table mt_private.hoc_checkouts enable row level security;
alter table mt_private.hoc_merchant_proofs enable row level security;alter table mt_private.hoc_merchant_notices enable row level security;
revoke all on mt_private.hoc_paid_gate,mt_private.hoc_checkouts,mt_private.hoc_merchant_proofs,mt_private.hoc_merchant_notices from public,anon,authenticated,service_role;
create trigger hoc_checkouts_permanent before update or delete on mt_private.hoc_checkouts for each row execute function mt_private.hoc_pay_no_change();
create trigger hoc_merchant_proofs_permanent before update or delete on mt_private.hoc_merchant_proofs for each row execute function mt_private.hoc_pay_no_change();

alter table public.mi_tierra_deliveries add column payment_proof_id uuid,add column payment_hold text check(payment_hold in ('cancelled','refunded'));
alter table public.mi_tierra_deliveries drop constraint hoc_payment_confirmation_shape;
alter table public.mi_tierra_deliveries add constraint hoc_payment_confirmation_shape check (
 (payment_status='confirmed' and payment_provider is not null and payment_reference is not null and payment_total_cents is not null
  and payment_total_cents>0 and payment_delivery_cents is not null and payment_delivery_cents=driver_fee_cents+hoc_fee_cents
  and payment_confirmed_at is not null and num_nonnulls(payment_confirmed_by,payment_attempt_id,payment_proof_id)=1
  and (payment_attempt_id is null or payment_provider='stripe') and (payment_proof_id is null or payment_provider='shopify'))
 or (payment_status<>'confirmed' and payment_provider is null and payment_reference is null and payment_total_cents is null
  and payment_delivery_cents is null and payment_confirmed_at is null and payment_confirmed_by is null and payment_attempt_id is null and payment_proof_id is null)
);

create function mt_private.hoc_destination_hash(d public.mi_tierra_deliveries) returns text language sql immutable set search_path='' as $$
 select encode(sha256(convert_to(jsonb_build_array(d.address,d.city,d.state,d.zip,d.pickup_address)::text,'UTF8')),'hex');
$$;
-- Freezes one request, or checks that a repeat asks for exactly the same amounts.
create function mt_private.hoc_checkout_lock(p_id uuid,p_order jsonb) returns void language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries;o public.mi_tierra_orders;k mt_private.hoc_checkouts;
 off integer:=(p_order->>'discount_cents')::integer;tax integer:=(p_order->>'tax_cents')::integer;tip integer:=(p_order->>'tip_cents')::integer;
begin
 select * into k from mt_private.hoc_checkouts where order_id=p_id;
 if found then
  if (k.discount_cents,k.tax_cents,k.tip_cents) is distinct from (off,tax,tip) then raise exception 'External reference conflict';end if;
  return;
 end if;
 select * into strict o from public.mi_tierra_orders where id=p_id;
 if not exists(select 1 from mt_private.hoc_merchants where slug=o.merchant_id and payment_proof='signed') then
  if num_nonnulls(off,tax,tip)>0 then raise exception 'Exact checkout amounts need signed payment proof';end if;
  return;
 end if;
 select * into strict d from public.mi_tierra_deliveries where order_id=p_id;
 if d.status<>'new' or d.payment_status<>'awaiting' then raise exception 'This request can no longer be priced';end if;
 insert into mt_private.hoc_checkouts(order_id,code,merchant_id,external_ref,destination_hash,distance_meters,food_cents,discount_cents,tax_cents,driver_fee_cents,hoc_fee_cents,tip_cents,total_cents,expires_at)
 values(p_id,'HOC-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),o.merchant_id,o.external_ref,mt_private.hoc_destination_hash(d),d.distance_meters,o.subtotal_cents,off,tax,d.driver_fee_cents,d.hoc_fee_cents,tip,
  o.subtotal_cents+tax+d.driver_fee_cents+d.hoc_fee_cents+tip,now()+interval '120 minutes');
end;$$;

-- Nothing about a frozen request can change, a staff member cannot call it paid, and an order
-- whose delivery money went back cannot leave the counter.
create function mt_private.hoc_checkout_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare locked boolean:=exists(select 1 from mt_private.hoc_checkouts where order_id=old.order_id);
begin
 if locked and (new.address,new.city,new.state,new.zip,new.pickup_address,new.distance_meters,new.driver_fee_cents,new.hoc_fee_cents,new.price_version)
   is distinct from (old.address,old.city,old.state,old.zip,old.pickup_address,old.distance_meters,old.driver_fee_cents,old.hoc_fee_cents,old.price_version) then
  raise exception 'Checkout amounts are frozen' using errcode='42501';end if;
 if new.payment_status='confirmed' and old.payment_status is distinct from 'confirmed' and new.payment_proof_id is null and (locked or exists(
   select 1 from public.mi_tierra_orders o join mt_private.hoc_merchants m on m.slug=o.merchant_id where o.id=new.order_id and o.external_ref is not null and m.payment_proof='signed')) then
  raise exception 'Signed payment proof required' using errcode='42501';end if;
 -- A held order is never on offer, so no driver can see it, claim it or collect it.
 if new.payment_hold is not null and new.status='assigned' then raise exception 'Payment is on hold' using errcode='42501';end if;
 if new.payment_hold is not null and new.status is distinct from old.status and new.status in ('ready','assigned','picked_up') and not (old.status='assigned' and new.status='ready') then
  raise exception 'Payment is on hold' using errcode='42501';end if;
 return new;
end;$$;
create trigger hoc_checkout_guard before update on public.mi_tierra_deliveries for each row execute function mt_private.hoc_checkout_guard();
revoke all on function mt_private.hoc_destination_hash(public.mi_tierra_deliveries),mt_private.hoc_checkout_lock(uuid,jsonb),mt_private.hoc_checkout_guard() from public,anon,authenticated,service_role;

-- Service only. The endpoint has already checked the signature and taken the merchant from its own
-- settings. A request is paid only when the signed order and the signed card payment both match.
create function mt_private.hoc_merchant_notice(p_merchant text,p_notice jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare what text:=p_notice->>'kind';dig text:=p_notice->>'digest';ref text;is_test boolean:=(p_notice->>'test')::boolean;prior mt_private.hoc_merchant_notices;
 n mt_private.hoc_merchant_notices;k mt_private.hoc_checkouts;d public.mi_tierra_deliveries;f jsonb;why text;res text;took bigint;proof uuid;
begin
 if not exists(select 1 from mt_private.hoc_merchants where slug=p_merchant and payment_proof='signed') then raise exception 'Merchant notices are closed' using errcode='42501';end if;
 if what is null or what not in ('paid','transaction','cancelled','refunded') or dig is null or is_test is null or coalesce(p_notice->>'order_ref','') !~ '^[0-9]{1,20}$' then raise exception 'Invalid notice';end if;
 ref:=encode(sha256(convert_to(p_notice->>'order_ref','UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended('hoc-notice:'||p_merchant||':'||ref,0));
 select * into prior from mt_private.hoc_merchant_notices where merchant_id=p_merchant and digest=dig;
 if found then return jsonb_build_object('result',prior.result,'reason',prior.reason,'repeat',true);end if;
 -- The same card payment or refund, sent again with a different body, still counts once.
 if exists(select 1 from mt_private.hoc_merchant_notices x where x.merchant_id=p_merchant and x.kind=what and x.provider_order_hash=ref and x.facts->>'event'=p_notice->>'event') then return jsonb_build_object('result','recorded','repeat',true);end if;
 -- Payments for the store's other orders are never linked to anything, so they are not kept.
 delete from mt_private.hoc_merchant_notices x where x.merchant_id=p_merchant and x.received_at<now()-interval '7 days' and x.kind<>'paid'
  and not exists(select 1 from mt_private.hoc_merchant_notices y where y.merchant_id=x.merchant_id and y.provider_order_hash=x.provider_order_hash and y.kind='paid');
 insert into mt_private.hoc_merchant_notices(merchant_id,digest,kind,provider_order_hash,code,test,facts,result)
 values(p_merchant,dig,what,ref,case when what='paid' then p_notice->>'code' end,is_test,p_notice-array['kind','digest','order_ref','test','code'],case when what='paid' then 'waiting' else 'recorded' end);

 if what in ('cancelled','refunded') then
  select order_id into proof from mt_private.hoc_merchant_proofs where merchant_id=p_merchant and provider_order_hash=ref;
  if not found then return jsonb_build_object('result','recorded');end if;
  -- A food refund leaves the delivery funded only if it names food lines from the paid order and all
  -- refunds so far stay within the food and tax that were paid.
  if what='refunded' and coalesce((p_notice->>'food_only')::boolean,false) and exists(
    select 1 from mt_private.hoc_checkouts c join mt_private.hoc_merchant_notices x on x.merchant_id=p_merchant and x.provider_order_hash=ref and x.kind='paid' and x.code=c.code and (x.facts->'food_lines')@>(p_notice->'lines')
     where c.order_id=proof and (select sum((r.facts->>'amount_cents')::bigint)<=c.food_cents+c.tax_cents and sum((r.facts->>'food_cents')::bigint)<=c.food_cents and sum((r.facts->>'tax_cents')::bigint)<=c.tax_cents
      from mt_private.hoc_merchant_notices r where r.merchant_id=p_merchant and r.provider_order_hash=ref and r.kind='refunded'))
   then return jsonb_build_object('result','recorded');end if;
  -- Before pickup this stops the order and takes the offer back from every driver, including one who
  -- accepted it. After pickup the driver finishes and keeps the fee and the tip.
  update public.mi_tierra_deliveries set payment_hold=coalesce(payment_hold,what),status=case when status='assigned' then 'ready' else status end,
    assigned_driver_id=case when status='assigned' then null else assigned_driver_id end,driver_accepted_at=case when status='assigned' then null else driver_accepted_at end,
    driver_accepted_attempt=case when status='assigned' then null else driver_accepted_attempt end,updated_at=now(),events=events||jsonb_build_array(jsonb_build_object('event','payment_'||what,'at',now(),'attempt',attempt))
   where order_id=proof and status not in ('handed_off','cancelled');
  if not found then return jsonb_build_object('result','recorded');end if;
  update mt_private.hoc_merchant_notices set result='held' where merchant_id=p_merchant and digest=dig;
  return jsonb_build_object('result','held');
 end if;

 -- A paid notice or a card payment can complete the pair, whichever comes last.
 select * into n from mt_private.hoc_merchant_notices x where x.merchant_id=p_merchant and x.provider_order_hash=ref and x.kind='paid' order by x.received_at desc,x.digest limit 1;
 if not found then return jsonb_build_object('result','recorded');end if;
 f:=n.facts;
 select * into k from mt_private.hoc_checkouts where merchant_id=p_merchant and code=n.code;
 if found then select * into d from public.mi_tierra_deliveries where order_id=k.order_id for update;end if;
 select coalesce(sum((x.facts->>'amount_cents')::bigint),0) into took from mt_private.hoc_merchant_notices x where x.merchant_id=p_merchant and x.provider_order_hash=ref and x.kind='transaction' and x.test=n.test and x.facts->>'currency'='USD'
  and x.facts->'gateways'<@case when n.test then '["bogus","shopify_payments"]'::jsonb else '["shopify_payments"]'::jsonb end;
 if exists(select 1 from mt_private.hoc_merchant_proofs where order_id=k.order_id and provider_order_hash=ref) then res:='confirmed';
 elsif k.order_id is null then why:='no_match';
 elsif not n.test and not (select live_enabled from mt_private.hoc_paid_gate) then why:='live_closed';
 elsif exists(select 1 from mt_private.hoc_merchant_proofs where order_id=k.order_id) then why:='second_payment';
 elsif exists(select 1 from mt_private.hoc_merchant_proofs where merchant_id=p_merchant and provider_order_hash=ref) then why:='order_reused';
 elsif coalesce((f->>'cancelled')::boolean,true) or exists(select 1 from mt_private.hoc_merchant_notices x where x.merchant_id=p_merchant and x.provider_order_hash=ref and x.kind in ('cancelled','refunded')) then why:='refunded_or_cancelled';
 elsif not coalesce((f->>'clean')::boolean,false) or f->>'currency' is distinct from 'USD'
  or ((f->>'food_cents')::bigint,(f->>'discount_cents')::bigint,(f->>'tax_cents')::bigint,(f->>'driver_fee_cents')::bigint,(f->>'hoc_fee_cents')::bigint,(f->>'tip_cents')::bigint,(f->>'total_cents')::bigint)
   is distinct from (k.food_cents::bigint,k.discount_cents::bigint,k.tax_cents::bigint,k.driver_fee_cents::bigint,k.hoc_fee_cents::bigint,k.tip_cents::bigint,k.total_cents::bigint) then why:='amount_mismatch';
 elsif exists(select 1 from mt_private.hoc_merchant_notices x where x.merchant_id=p_merchant and x.provider_order_hash=ref and x.kind='transaction' and not x.facts->'gateways'<@'["bogus","shopify_payments"]'::jsonb)
  or f->'gateways'?'manual' then why:='manual_payment';
 elsif (f->>'paid_at') is null or (f->>'paid_at')::timestamptz<k.created_at-interval '1 minute' then why:='paid_before_quote';
 elsif (f->>'paid_at')::timestamptz>k.expires_at then why:='quote_expired';
 elsif (f->>'at') is null or (f->>'at')::timestamptz not between n.received_at-interval '2 days' and n.received_at+interval '5 minutes' then why:='stale';
 elsif d.order_id is null or d.status not in ('new','accepted') or d.payment_status not in ('awaiting','link_sent') or mt_private.hoc_destination_hash(d)<>k.destination_hash then why:='delivery_closed';
 elsif took>k.total_cents then why:='amount_mismatch';
 elsif took<k.total_cents then res:='waiting';
 else
  insert into mt_private.hoc_merchant_proofs(order_id,merchant_id,provider_order_hash,test,paid_at) values(k.order_id,p_merchant,ref,n.test,(f->>'paid_at')::timestamptz) returning id into proof;
  insert into mt_private.hoc_payment_receipts(merchant_id,provider,reference_hash,order_id) values(p_merchant,'shopify',ref,k.order_id);
  update public.mi_tierra_deliveries set payment_status='confirmed',payment_provider='shopify',payment_reference=coalesce(f->>'name',k.code),payment_total_cents=k.total_cents,payment_delivery_cents=k.driver_fee_cents+k.hoc_fee_cents,
   payment_confirmed_at=now(),payment_proof_id=proof,events=events||jsonb_build_array(jsonb_build_object('event','payment_confirmed','at',now(),'attempt',d.attempt,'by','signed_notice')) where order_id=k.order_id;
  res:='confirmed';
 end if;
 res:=coalesce(res,'review');
 update mt_private.hoc_merchant_notices set result=res,reason=why where merchant_id=p_merchant and digest=n.digest;
 return jsonb_build_object('result',res,'reason',why);
end;$$;
create function public.hoc_merchant_notice(p_merchant text,p_notice jsonb) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_merchant_notice(p_merchant,p_notice)$$;
revoke all on function public.hoc_merchant_notice(text,jsonb),mt_private.hoc_merchant_notice(text,jsonb) from public,anon,authenticated;
grant execute on function public.hoc_merchant_notice(text,jsonb),mt_private.hoc_merchant_notice(text,jsonb) to service_role;

-- What one merchant's own tablet shows: the frozen lines, the payment state and what needs a check.
create function mt_private.hoc_merchant_checkouts(p_merchant text) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not mt_private.hoc_staff_for(p_merchant) then raise exception 'Merchant only' using errcode='42501';end if;
 return (with mine as (select k.*,d.status,d.payment_hold,d.payment_proof_id is not null paid,p.provider_order_hash ref,
   (select n.reason from mt_private.hoc_merchant_notices n where n.merchant_id=p_merchant and n.code=k.code and n.result='review' order by n.received_at desc limit 1) review
   from mt_private.hoc_checkouts k join public.mi_tierra_deliveries d on d.order_id=k.order_id left join mt_private.hoc_merchant_proofs p on p.order_id=k.order_id where k.merchant_id=p_merchant),
  back as (select provider_order_hash ref,sum((facts->>'amount_cents')::bigint) cents from mt_private.hoc_merchant_notices where merchant_id=p_merchant and kind='refunded' group by 1),
  todo as (select n.received_at at,n.code,(n.facts->>'total_cents')::bigint total_cents,n.reason from mt_private.hoc_merchant_notices n left join back b on b.ref=n.provider_order_hash
    where n.merchant_id=p_merchant and n.result='review' and n.received_at>now()-interval '14 days' and coalesce(b.cents,0)<coalesce((n.facts->>'total_cents')::bigint,1)
   union all select m.created_at,m.code,m.total_cents-coalesce(b.cents,0),'refund_due' from mine m left join back b on b.ref=m.ref where m.paid and m.status='cancelled' and coalesce(b.cents,0)<m.total_cents)
 select jsonb_build_object('orders',coalesce((select jsonb_object_agg(m.order_id,jsonb_build_object('code',m.code,'food_cents',m.food_cents,'discount_cents',m.discount_cents,'tax_cents',m.tax_cents,'driver_fee_cents',m.driver_fee_cents,'hoc_fee_cents',m.hoc_fee_cents,'tip_cents',m.tip_cents,'total_cents',m.total_cents,'expires_at',m.expires_at,'paid',m.paid,'hold',m.payment_hold,'review',case when m.paid then null else m.review end,'refunded_cents',coalesce(b.cents,0))) from mine m left join back b on b.ref=m.ref where m.status not in ('handed_off','cancelled')),'{}'),
  'attention',coalesce((select jsonb_agg(jsonb_build_object('code',code,'total_cents',total_cents,'reason',reason) order by at) from todo),'[]')));
end;$$;
create function public.hoc_merchant_checkouts(p_merchant text) returns jsonb language sql stable security invoker set search_path='' as $$select mt_private.hoc_merchant_checkouts(p_merchant)$$;
revoke all on function public.hoc_merchant_checkouts(text),mt_private.hoc_merchant_checkouts(text) from public,anon,authenticated,service_role;
grant execute on function public.hoc_merchant_checkouts(text),mt_private.hoc_merchant_checkouts(text) to authenticated;

-- From merchant-price-v2.sql, now freezing the checkout as well.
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
   perform mt_private.hoc_checkout_lock(o.id,p_order);
   return jsonb_build_object('order_number',o.order_number,'id',o.id);
 end if;
 if exists(select 1 from mt_private.hoc_external_keys where merchant_id=p_merchant and reference_hash=encode(sha256(convert_to(ref,'UTF8')),'hex')) then raise exception 'External reference already archived';end if;
 insert into public.mi_tierra_orders(request_id,merchant_id,external_ref,customer_name,customer_phone,pickup_time,order_items,subtotal_cents)
 values(rid,p_merchant,ref,p_order->>'customer_name',p_order->>'customer_phone',(p_order->>'pickup_time')::timestamptz,jsonb_build_array(jsonb_build_object('id','external','name','Merchant order','qty',1)),(p_order->>'subtotal_cents')::integer) returning * into o;
 insert into public.mi_tierra_deliveries(order_id,address,city,state,zip,notes,distance_meters,driver_fee_cents,hoc_fee_cents,price_version,events)
 values(o.id,p_delivery->>'address',p_delivery->>'city','IN',p_delivery->>'zip',p_delivery->>'notes',(p_delivery->>'distance_meters')::integer,(p_delivery->>'driver_fee_cents')::integer,(p_delivery->>'hoc_fee_cents')::integer,coalesce(p_delivery->>'price_version','v1'),jsonb_build_array(jsonb_build_object('event','new','at',now(),'attempt',0,'actor',p_actor)));
 insert into mt_private.hoc_external_keys values(p_merchant,encode(sha256(convert_to(ref,'UTF8')),'hex'),o.id);
 perform mt_private.hoc_checkout_lock(o.id,p_order);
 return jsonb_build_object('order_number',o.order_number,'id',o.id);
end;$$;
create or replace function mt_private.hoc_merchant_config(p_merchant text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m mt_private.hoc_merchants;
begin
 if not mt_private.hoc_staff_for(p_merchant) then raise exception 'Merchant only' using errcode='42501';end if;
 select * into strict m from mt_private.hoc_merchants where slug=p_merchant;
 return jsonb_build_object('merchant_id',m.slug,'name',m.name,'pickup_address',m.pickup_address,'intake_enabled',m.intake_enabled,'price_version',m.price_version,'payment_proof',m.payment_proof,'driver_online',mt_private.hoc_driver_available());
end;$$;

-- From hoc-pay.sql. Orders with signed proof are recorded and settled whether or not HOC Pay is on.
create or replace function mt_private.hoc_pay_delivered() returns trigger language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries;a mt_private.hoc_pay_attempts;tip integer;fee integer:=new.driver_cents+new.hoc_cents;
begin
 select * into d from public.mi_tierra_deliveries where order_id=new.order_id;
 -- Paid to the merchant and proved by signed notices: the merchant owes HOC the fees and the tip.
 if d.payment_proof_id is not null then
  select k.tip_cents into strict tip from mt_private.hoc_checkouts k where k.order_id=new.order_id;
  perform mt_private.hoc_pay_post('delivered:'||new.order_id,new.merchant_id,new.order_id,'delivered_weekly',
   jsonb_build_object('merchant_receivable',fee+tip,'driver_payable',-new.driver_cents,'driver_tip_payable',-tip,'hoc_fee_revenue',-new.hoc_cents));
  return new;
 end if;
 if not mt_private.hoc_pay_on() then return new;end if;
 if d.payment_attempt_id is not null then
  select * into strict a from mt_private.hoc_pay_attempts where id=d.payment_attempt_id for update;
  if fee<>a.fee_cents then raise exception 'Delivery fee does not match payment';end if;
  perform mt_private.hoc_pay_post('delivered:'||new.order_id,new.merchant_id,new.order_id,'delivered_automatic',
   jsonb_build_object('deferred_delivery',fee-a.fee_refunded_cents,'fee_refund_cost',a.fee_refunded_cents,'driver_payable',-new.driver_cents,'hoc_fee_revenue',-new.hoc_cents,
    -- The driver is owed the tip the customer left standing when the order was handed over.
    'deferred_tip',a.tip_cents-a.tip_refunded_cents,'driver_tip_payable',a.tip_refunded_cents-a.tip_cents));
 elsif d.payment_status='confirmed' then
  perform mt_private.hoc_pay_post('delivered:'||new.order_id,new.merchant_id,new.order_id,'delivered_weekly',
   jsonb_build_object('merchant_receivable',fee,'driver_payable',-new.driver_cents,'hoc_fee_revenue',-new.hoc_cents));
 end if;
 return new;
end;$$;
create or replace function mt_private.hoc_pay_settle(p_merchant text,p_cents integer,p_reference text) returns jsonb language plpgsql security definer set search_path='' as $$
declare due integer;k text:='settle:'||p_merchant||':'||p_reference;prior integer;
begin
 if not exists(select 1 from mt_private.hoc_merchant_proofs where merchant_id=p_merchant) then perform mt_private.hoc_pay_require_on();end if;
 if not mt_private.hoc_is_network_operator() then raise exception 'Settlement unavailable' using errcode='42501';end if;
 if p_cents is null or p_cents<=0 or p_reference is null or p_reference !~ '^[A-Za-z0-9][A-Za-z0-9 ._:#-]{0,79}$' then raise exception 'Invalid settlement';end if;
 perform pg_advisory_xact_lock(hashtext('hoc-settle:'||p_merchant));
 select e.cents into prior from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id and e.account='settlement_cash' where j.source_key=k;
 select coalesce(sum(e.cents),0) into due from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where j.merchant_id=p_merchant and e.account='merchant_receivable';
 if prior is not null then
  if prior<>p_cents then raise exception 'Settlement reference already used';end if;
 else
  if p_cents>due then raise exception 'Settlement is more than the balance due';end if;
  perform mt_private.hoc_pay_post(k,p_merchant,null,'weekly_settlement',jsonb_build_object('settlement_cash',p_cents,'merchant_receivable',-p_cents));due:=due-p_cents;
 end if;
 return jsonb_build_object('merchant',p_merchant,'due_cents',due);
end;$$;
create or replace function mt_private.hoc_pay_balances() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from mt_private.hoc_merchant_proofs) then perform mt_private.hoc_pay_require_on();end if;
 if not mt_private.hoc_is_network_operator() then raise exception 'Balances unavailable' using errcode='42501';end if;
 return coalesce((select jsonb_object_agg(merchant_id,accounts) from (select merchant_id,jsonb_object_agg(account,cents) accounts from
  (select j.merchant_id,e.account,sum(e.cents) cents from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where mt_private.hoc_pay_on() or exists(select 1 from mt_private.hoc_merchant_proofs p where p.merchant_id=j.merchant_id) group by 1,2) x group by 1) y),'{}'::jsonb);
end;$$;

-- From driver-tips.sql, with tips the merchant collected and proved.
create or replace function mt_private.hoc_driver_tip_left(p_order uuid) returns integer language sql stable security definer set search_path='' as $$
 select coalesce((select a.tip_cents-a.tip_refunded_cents from public.mi_tierra_deliveries d join mt_private.hoc_pay_attempts a on a.id=d.payment_attempt_id where d.order_id=p_order and a.state='succeeded'),
  (select k.tip_cents from public.mi_tierra_deliveries d join mt_private.hoc_checkouts k on k.order_id=d.order_id where d.order_id=p_order and d.payment_proof_id is not null),0);
$$;

-- From weekly-scorecard.sql. A test payment is never counted as a real order.
create or replace function mt_private.hoc_weekly_scorecard(p_monday date,p_sandbox boolean default false) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;last_day date:=p_monday+6;
 t0 timestamptz:=p_monday::timestamp at time zone 'America/Indiana/Indianapolis';t1 timestamptz:=(p_monday+7)::timestamp at time zone 'America/Indiana/Indianapolis';
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501';end if;
 if p_monday is null or p_sandbox is null or extract(isodow from p_monday)<>1 or p_monday>today or p_monday<today-400 then raise exception 'Choose the Monday of a week';end if;
 return (with sandbox as (select distinct order_id from mt_private.hoc_pay_attempts where mode='sandbox' and charge_ref is not null union select order_id from mt_private.hoc_merchant_proofs where test),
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
commit;
