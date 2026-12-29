-- Apply after multi-merchant.sql in a disposable database first.
-- No operator, merchant or payment activation occurs here.
begin;
create table mt_private.hoc_network_operators (
 user_id uuid primary key references auth.users(id) on delete cascade
);
create table mt_private.hoc_network_costs (
 id uuid primary key,
 merchant_id text references mt_private.hoc_merchants(slug),
 day date not null,
 category text not null check(category in ('hosting','routing','processing','insurance','marketing','other')),
 cents integer not null check(cents between 1 and 100000000),
 created_by uuid not null,
 created_at timestamptz not null default now(),
 voided_at timestamptz,
 voided_by uuid
);
alter table mt_private.hoc_network_operators enable row level security;
alter table mt_private.hoc_network_costs enable row level security;
revoke all on mt_private.hoc_network_operators, mt_private.hoc_network_costs from public,anon,authenticated;
create index hoc_network_cost_day on mt_private.hoc_network_costs(day,merchant_id) where voided_at is null;

create function mt_private.hoc_is_network_operator() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from mt_private.hoc_network_operators o join auth.users u on u.id=o.user_id
 where o.user_id=auth.uid() and u.email_confirmed_at is not null);
$$;

create function mt_private.hoc_network_report(p_start date,p_end date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501';end if;
 if p_start is null or p_end is null or p_start>p_end or p_end>today or p_start<today-366 then raise exception 'Invalid reporting period';end if;
 return jsonb_build_object(
 'merchants',coalesce((
  with earnings as (
   select merchant_id,count(*) orders,sum(driver_cents) driver_cents,sum(hoc_cents) hoc_cents
   from mt_private.driver_earnings where day between p_start and p_end group by merchant_id
  ), costs as (
   select merchant_id,sum(cents) cost_cents from mt_private.hoc_network_costs
   where day between p_start and p_end and voided_at is null group by merchant_id
  ), active as (
   select o.merchant_id,count(*) active_orders from public.mi_tierra_orders o
   join public.mi_tierra_deliveries d on d.order_id=o.id
   where d.status in ('new','accepted','ready','assigned','picked_up','failed','returned') group by o.merchant_id
  )
  select jsonb_agg(jsonb_build_object('merchant_id',m.slug,'name',m.name,
   'intake_enabled',m.intake_enabled,'pickup_configured',nullif(trim(m.pickup_address),'') is not null,
   'verified_staff',case when m.slug='mi-tierra' then null else
     (select count(*) from mt_private.hoc_merchant_staff s join auth.users u on u.id=s.user_id
      where s.merchant_id=m.slug and u.email_confirmed_at is not null) end,
   'active_orders',coalesce(a.active_orders,0),'orders',coalesce(e.orders,0),
   'driver_cents',coalesce(e.driver_cents,0),'hoc_cents',coalesce(e.hoc_cents,0),
   'cost_cents',coalesce(c.cost_cents,0)) order by m.slug)
   from mt_private.hoc_merchants m left join earnings e on e.merchant_id=m.slug
   left join costs c on c.merchant_id=m.slug left join active a on a.merchant_id=m.slug
 ),'[]'::jsonb),
 'costs',coalesce((select jsonb_agg(jsonb_build_object('id',id,'merchant_id',merchant_id,'day',day,'category',category,'cents',cents) order by day desc,created_at desc,id)
 from mt_private.hoc_network_costs where day between p_start and p_end and voided_at is null),'[]'::jsonb));
end;$$;

create function mt_private.hoc_network_add_cost(p_id uuid,p_merchant text,p_day date,p_category text,p_cents integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501';end if;
 if p_id is null or p_day is null or p_day>today or p_day<today-366 or p_category is null or p_category not in ('hosting','routing','processing','insurance','marketing','other') or p_cents is null or p_cents not between 1 and 100000000 then raise exception 'Invalid network cost';end if;
 insert into mt_private.hoc_network_costs(id,merchant_id,day,category,cents,created_by)
 values(p_id,p_merchant,p_day,p_category,p_cents,auth.uid()) on conflict(id) do nothing;
 if not exists(select 1 from mt_private.hoc_network_costs where id=p_id and created_by=auth.uid() and merchant_id is not distinct from p_merchant and day=p_day and category=p_category and cents=p_cents and voided_at is null) then raise exception 'Cost reference conflict';end if;
 return true;
end;$$;

create function mt_private.hoc_network_void_cost(p_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501';end if;
 update mt_private.hoc_network_costs set voided_at=now(),voided_by=auth.uid() where id=p_id and voided_at is null;
 return found;
end;$$;

create function public.hoc_is_network_operator() returns boolean language sql stable security invoker set search_path='' as $$ select mt_private.hoc_is_network_operator(); $$;
create function public.hoc_network_report(p_start date,p_end date) returns jsonb language sql stable security invoker set search_path='' as $$ select mt_private.hoc_network_report(p_start,p_end); $$;
create function public.hoc_network_add_cost(p_id uuid,p_merchant text,p_day date,p_category text,p_cents integer) returns boolean language sql security invoker set search_path='' as $$ select mt_private.hoc_network_add_cost(p_id,p_merchant,p_day,p_category,p_cents); $$;
create function public.hoc_network_void_cost(p_id uuid) returns boolean language sql security invoker set search_path='' as $$ select mt_private.hoc_network_void_cost(p_id); $$;
revoke all on function public.hoc_is_network_operator(),mt_private.hoc_is_network_operator(),public.hoc_network_report(date,date),mt_private.hoc_network_report(date,date),public.hoc_network_add_cost(uuid,text,date,text,integer),mt_private.hoc_network_add_cost(uuid,text,date,text,integer),public.hoc_network_void_cost(uuid),mt_private.hoc_network_void_cost(uuid) from public,anon,authenticated;
grant execute on function public.hoc_is_network_operator(),mt_private.hoc_is_network_operator(),public.hoc_network_report(date,date),mt_private.hoc_network_report(date,date),public.hoc_network_add_cost(uuid,text,date,text,integer),mt_private.hoc_network_add_cost(uuid,text,date,text,integer),public.hoc_network_void_cost(uuid),mt_private.hoc_network_void_cost(uuid) to authenticated;
commit;
