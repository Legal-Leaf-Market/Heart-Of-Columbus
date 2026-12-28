-- Private operations data. No customer addresses in mileage or earnings ledgers.
create table mt_private.driver_presence (
 driver_id uuid primary key references auth.users(id) on delete cascade,
 available boolean not null default false, heartbeat_at timestamptz not null default now()
);
create table mt_private.driver_batch (
 driver_id uuid primary key references auth.users(id) on delete cascade,
 order_ids uuid[] not null default '{}' check(cardinality(order_ids)<=3)
);
create table mt_private.driver_mileage (
 id uuid primary key, driver_id uuid not null references auth.users(id) on delete cascade,
 day date not null, start_tenths integer not null check(start_tenths>=0),
 end_tenths integer not null check(end_tenths>start_tenths and end_tenths-start_tenths<=5000),
 created_at timestamptz not null default now(), voided_at timestamptz
);
create index mt_mileage_day on mt_private.driver_mileage(driver_id,day);
create table mt_private.driver_earnings (
 order_id uuid primary key, driver_id uuid not null references auth.users(id) on delete cascade,
 day date not null, delivered_at timestamptz not null,
 driver_cents integer not null, hoc_cents integer not null
);
create index mt_earnings_day on mt_private.driver_earnings(driver_id,day);
alter table mt_private.driver_presence enable row level security;
alter table mt_private.driver_batch enable row level security;
alter table mt_private.driver_mileage enable row level security;
alter table mt_private.driver_earnings enable row level security;
revoke all on mt_private.driver_presence,mt_private.driver_batch,mt_private.driver_mileage,mt_private.driver_earnings from public,anon,authenticated;

-- Staff can see only the online flag, not financial or mileage data.
create function mt_private.mt_driver_presence() returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if not (mt_private.mt_is_staff() or mt_private.mt_is_driver()) then raise exception 'Not authorized' using errcode='42501';end if;
 return exists(select 1 from mt_private.driver_presence p join auth.users u on u.id=p.driver_id join mt_private.driver_invited i on lower(u.email)=i.email where u.email_confirmed_at is not null and p.available and p.heartbeat_at>now()-interval '3 minutes');
end;$$;
create function mt_private.mt_driver_set_available(p_available boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_available is null then raise exception 'Availability required';end if;
 insert into mt_private.driver_presence(driver_id,available,heartbeat_at) values(auth.uid(),p_available,now())
 on conflict(driver_id) do update set available=excluded.available,heartbeat_at=excluded.heartbeat_at;
 return p_available;
end;$$;
-- Heartbeat cannot change an offline driver to online.
create function mt_private.mt_driver_heartbeat() returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 update mt_private.driver_presence set heartbeat_at=now() where driver_id=auth.uid() and available and heartbeat_at>now()-interval '3 minutes';
 return found;
end;$$;
create function mt_private.mt_driver_save_batch(p_ids uuid[]) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_ids is null or cardinality(p_ids)>3 or cardinality(p_ids)<>(select count(distinct x) from unnest(p_ids) x) then raise exception 'Choose up to three unique orders';end if;
 if exists(select 1 from unnest(p_ids) x where not exists(select 1 from public.mi_tierra_deliveries d where d.order_id=x and d.status in ('assigned','picked_up') and d.attempt>0)) then raise exception 'Only active assigned orders can be batched';end if;
 insert into mt_private.driver_batch(driver_id,order_ids) values(auth.uid(),p_ids) on conflict(driver_id) do update set order_ids=excluded.order_ids;
 return true;
end;$$;
create function mt_private.mt_driver_log_mileage(p_id uuid,p_day date,p_start integer,p_end integer) returns boolean language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date; existing mt_private.driver_mileage;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_id is null or p_day is null or p_day>today or p_day<today-90 or p_start is null or p_end is null or p_start<0 or p_end<=p_start or p_end::bigint-p_start>5000 then raise exception 'Enter valid odometer readings and date';end if;
 perform pg_advisory_xact_lock(hashtext(auth.uid()::text||':mileage'));
 select * into existing from mt_private.driver_mileage where id=p_id;
 if found then
  if existing.driver_id=auth.uid() and existing.day=p_day and existing.start_tenths=p_start and existing.end_tenths=p_end and existing.voided_at is null then return true;end if;
  raise exception 'Mileage entry conflict';
 end if;
 if exists(select 1 from mt_private.driver_mileage where driver_id=auth.uid() and voided_at is null and start_tenths<p_end and end_tenths>p_start) then raise exception 'Odometer readings overlap another entry';end if;
 insert into mt_private.driver_mileage(id,driver_id,day,start_tenths,end_tenths) values(p_id,auth.uid(),p_day,p_start,p_end);
 return true;
end;$$;
create function mt_private.mt_driver_void_mileage(p_id uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 update mt_private.driver_mileage set voided_at=now() where id=p_id and driver_id=auth.uid() and voided_at is null;
 return found;
end;$$;
create function mt_private.mt_driver_operations(p_day date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_day is null or p_day>today or p_day<today-90 then raise exception 'Invalid report date';end if;
 return jsonb_build_object(
 'available',mt_private.mt_driver_presence(),
 'batch',coalesce((select jsonb_agg(x.id order by x.pos) from mt_private.driver_batch b cross join lateral unnest(b.order_ids) with ordinality x(id,pos) join public.mi_tierra_deliveries d on d.order_id=x.id and d.status in ('assigned','picked_up') where b.driver_id=auth.uid()),'[]'::jsonb),
 'earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0),'hoc_cents',coalesce(sum(hoc_cents),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day=p_day),
 'mileage',coalesce((select jsonb_agg(jsonb_build_object('id',id,'start_tenths',start_tenths,'end_tenths',end_tenths) order by start_tenths) from mt_private.driver_mileage where driver_id=auth.uid() and day=p_day and voided_at is null),'[]'::jsonb));
end;$$;
-- Fail closed for both new dispatch and redispatch; availability expiry does not
-- affect custody, completion or return of jobs that have already been assigned.
create function mt_private.mt_driver_dispatch_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='assigned' and old.status is distinct from new.status and not exists(select 1 from mt_private.driver_presence p join auth.users u on u.id=p.driver_id join mt_private.driver_invited i on lower(u.email)=i.email where u.email_confirmed_at is not null and p.available and p.heartbeat_at>now()-interval '3 minutes') then raise exception 'Jake is offline — do not dispatch';end if;
 if new.status='handed_off' and old.status is distinct from new.status then
  if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
  insert into mt_private.driver_earnings(order_id,driver_id,day,delivered_at,driver_cents,hoc_cents) values(new.order_id,auth.uid(),(now() at time zone 'America/Indiana/Indianapolis')::date,now(),new.driver_fee_cents,new.hoc_fee_cents) on conflict(order_id) do nothing;
 end if;
 return new;
end;$$;
create trigger mt_driver_dispatch_guard before update of status on public.mi_tierra_deliveries for each row execute function mt_private.mt_driver_dispatch_guard();
revoke all on function mt_private.mt_driver_dispatch_guard() from public,anon,authenticated;
-- Public invoker wrappers; all private functions individually enforce roles.
create function public.mt_driver_presence() returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_presence(); $$;
revoke all on function public.mt_driver_presence() from public,anon,authenticated;
grant execute on function public.mt_driver_presence() to authenticated;
revoke all on function mt_private.mt_driver_presence() from public,anon,authenticated;
grant execute on function mt_private.mt_driver_presence() to authenticated;
create function public.mt_driver_set_available(p_available boolean) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_set_available(p_available); $$;
revoke all on function public.mt_driver_set_available(boolean) from public,anon,authenticated;
grant execute on function public.mt_driver_set_available(boolean) to authenticated;
revoke all on function mt_private.mt_driver_set_available(boolean) from public,anon,authenticated;
grant execute on function mt_private.mt_driver_set_available(boolean) to authenticated;
create function public.mt_driver_heartbeat() returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_heartbeat(); $$;
revoke all on function public.mt_driver_heartbeat() from public,anon,authenticated;
grant execute on function public.mt_driver_heartbeat() to authenticated;
revoke all on function mt_private.mt_driver_heartbeat() from public,anon,authenticated;
grant execute on function mt_private.mt_driver_heartbeat() to authenticated;
create function public.mt_driver_save_batch(p_ids uuid[]) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_save_batch(p_ids); $$;
revoke all on function public.mt_driver_save_batch(uuid[]) from public,anon,authenticated;
grant execute on function public.mt_driver_save_batch(uuid[]) to authenticated;
revoke all on function mt_private.mt_driver_save_batch(uuid[]) from public,anon,authenticated;
grant execute on function mt_private.mt_driver_save_batch(uuid[]) to authenticated;
create function public.mt_driver_log_mileage(p_id uuid,p_day date,p_start integer,p_end integer) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_log_mileage(p_id,p_day,p_start,p_end); $$;
revoke all on function public.mt_driver_log_mileage(uuid,date,integer,integer) from public,anon,authenticated;
grant execute on function public.mt_driver_log_mileage(uuid,date,integer,integer) to authenticated;
revoke all on function mt_private.mt_driver_log_mileage(uuid,date,integer,integer) from public,anon,authenticated;
grant execute on function mt_private.mt_driver_log_mileage(uuid,date,integer,integer) to authenticated;
create function public.mt_driver_void_mileage(p_id uuid) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_void_mileage(p_id); $$;
revoke all on function public.mt_driver_void_mileage(uuid) from public,anon,authenticated;
grant execute on function public.mt_driver_void_mileage(uuid) to authenticated;
revoke all on function mt_private.mt_driver_void_mileage(uuid) from public,anon,authenticated;
grant execute on function mt_private.mt_driver_void_mileage(uuid) to authenticated;
create function public.mt_driver_operations(p_day date) returns jsonb language sql security invoker set search_path='' as $$ select mt_private.mt_driver_operations(p_day); $$;
revoke all on function public.mt_driver_operations(date) from public,anon,authenticated;
grant execute on function public.mt_driver_operations(date) to authenticated;
revoke all on function mt_private.mt_driver_operations(date) from public,anon,authenticated;
grant execute on function mt_private.mt_driver_operations(date) to authenticated;
