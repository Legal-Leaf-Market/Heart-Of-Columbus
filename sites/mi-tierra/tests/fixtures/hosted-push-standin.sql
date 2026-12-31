-- Disposable database only. A stand-in for the push alert pieces that exist on the hosted database but
-- not in this repository. Names come from the release preflight and network-availability.sql. The bodies
-- are written for this test, so a pass here does not prove the hosted bodies. RELEASE.md says how to
-- rehearse with the real ones.
create table mt_private.driver_push_device(driver_id uuid primary key references auth.users(id) on delete cascade,subscription jsonb not null,verified_at timestamptz);
create table mt_private.push_outbox(id bigint generated always as identity primary key,order_id uuid not null,attempt integer not null,claimed_at timestamptz,unique(order_id,attempt));
alter table mt_private.driver_push_device enable row level security;alter table mt_private.push_outbox enable row level security;
alter table mt_private.driver_presence add column background_until timestamptz;
create or replace function mt_private.mt_driver_set_available(p_available boolean) returns boolean language plpgsql security definer set search_path='' as $$
declare verified boolean:=exists(select 1 from mt_private.driver_push_device where driver_id=auth.uid() and verified_at is not null);
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_available is null then raise exception 'Availability required';end if;
 insert into mt_private.driver_presence(driver_id,available,heartbeat_at,background_until) values(auth.uid(),p_available,now(),case when p_available and verified then now()+interval '8 hours' end)
 on conflict(driver_id) do update set available=excluded.available,heartbeat_at=excluded.heartbeat_at,background_until=excluded.background_until;
 return p_available;
end;$$;
create or replace function mt_private.mt_driver_heartbeat() returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 update mt_private.driver_presence set heartbeat_at=now() where driver_id=auth.uid() and available and (heartbeat_at>now()-interval '3 minutes' or background_until>now());
 return found;
end;$$;
create or replace function mt_private.mt_driver_presence() returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if not (mt_private.mt_is_staff() or mt_private.mt_is_driver()) then raise exception 'Not authorized' using errcode='42501';end if;
 return exists(select 1 from mt_private.driver_presence p join auth.users u on u.id=p.driver_id join mt_private.driver_invited i on lower(u.email)=i.email where u.email_confirmed_at is not null and p.available
  and (p.heartbeat_at>now()-interval '3 minutes' or (p.background_until>now() and exists(select 1 from mt_private.driver_push_device d where d.driver_id=p.driver_id and d.verified_at is not null))));
end;$$;
create function mt_private.push_on_offer() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='assigned' and old.status is distinct from new.status then insert into mt_private.push_outbox(order_id,attempt) values(new.order_id,new.attempt) on conflict do nothing;end if;
 return null;
end;$$;
create trigger push_on_offer after update on public.mi_tierra_deliveries for each row execute function mt_private.push_on_offer();
-- The sender works as the service role, with no signed in person.
create function public.push_claim() returns jsonb language plpgsql security definer set search_path='' as $$
declare o mt_private.push_outbox;
begin
 select * into o from mt_private.push_outbox where claimed_at is null order by id limit 1 for update skip locked;if not found then return null;end if;
 update mt_private.push_outbox set claimed_at=now() where id=o.id;
 return jsonb_build_object('order_id',o.order_id,'devices',(select count(*) from mt_private.driver_push_device d join mt_private.driver_presence p using(driver_id) where d.verified_at is not null and p.available));
end;$$;
create function public.push_device_gone(p_driver uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 delete from mt_private.driver_push_device where driver_id=p_driver;update mt_private.driver_presence set background_until=null where driver_id=p_driver;return found;
end;$$;
revoke all on function mt_private.push_on_offer(),public.push_claim(),public.push_device_gone(uuid) from public,anon,authenticated,service_role;
grant execute on function public.push_claim(),public.push_device_gone(uuid) to service_role;
