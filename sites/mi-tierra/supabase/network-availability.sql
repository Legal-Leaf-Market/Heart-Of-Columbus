-- Apply after the network migration. Preserve the installed driver push baseline
-- while remaining compatible with disposable databases that lack push tables.
begin;
create function mt_private.hoc_driver_available() returns boolean
language plpgsql stable security definer set search_path='' as $$
declare available boolean;
begin
 if pg_catalog.to_regclass('mt_private.driver_push_device') is not null then
  -- The verified-device table and bounded background field are installed together.
  execute $sql$select exists(select 1 from mt_private.driver_presence p join auth.users u on u.id=p.driver_id
   join mt_private.driver_invited i on lower(u.email)=i.email
   where u.email_confirmed_at is not null and p.available and
   (p.heartbeat_at>now()-interval '3 minutes' or (p.background_until>now() and
     exists(select 1 from mt_private.driver_push_device d where d.driver_id=p.driver_id and d.verified_at is not null))))$sql$ into available;
  return available;
 end if;
 return exists(select 1 from mt_private.driver_presence p join auth.users u on u.id=p.driver_id
  join mt_private.driver_invited i on lower(u.email)=i.email where u.email_confirmed_at is not null
  and p.available and p.heartbeat_at>now()-interval '3 minutes');
end;$$;
revoke all on function mt_private.hoc_driver_available() from public,anon,authenticated,service_role;
create or replace function mt_private.mt_driver_dispatch_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='assigned' and old.status is distinct from new.status and not mt_private.hoc_driver_available() then raise exception 'Driver is offline; do not dispatch';end if;
 if new.status='handed_off' and old.status is distinct from new.status then
  if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
  insert into mt_private.driver_earnings(order_id,driver_id,day,delivered_at,driver_cents,hoc_cents,merchant_id) values(new.order_id,auth.uid(),(now() at time zone 'America/Indiana/Indianapolis')::date,now(),new.driver_fee_cents,new.hoc_fee_cents,(select merchant_id from public.mi_tierra_orders where id=new.order_id)) on conflict(order_id) do nothing;
 end if;
 return new;
end;$$;
create or replace function mt_private.hoc_merchant_config(p_merchant text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m mt_private.hoc_merchants;
begin
 if not mt_private.hoc_staff_for(p_merchant) then raise exception 'Merchant only' using errcode='42501';end if;
 select * into strict m from mt_private.hoc_merchants where slug=p_merchant;
 return jsonb_build_object('merchant_id',m.slug,'name',m.name,'pickup_address',m.pickup_address,'intake_enabled',m.intake_enabled,'driver_online',mt_private.hoc_driver_available());
end;$$;
commit;
