-- Driver-only financial log. Actual expenses and work time are independent of customer PII.
create table mt_private.driver_expenses (
 id uuid primary key, driver_id uuid not null references auth.users(id) on delete cascade,
 day date not null, category text not null check(category in ('fuel','maintenance','insurance','parking','processing','other')),
 cents integer not null check(cents between 1 and 1000000),
 created_at timestamptz not null default now(), voided_at timestamptz
);
create table mt_private.driver_hours (
 driver_id uuid not null references auth.users(id) on delete cascade, day date not null,
 minutes integer not null check(minutes between 0 and 1440), primary key(driver_id,day)
);
alter table mt_private.driver_expenses enable row level security;
alter table mt_private.driver_hours enable row level security;
revoke all on mt_private.driver_expenses,mt_private.driver_hours from public,anon,authenticated;
create index mt_expense_driver_day on mt_private.driver_expenses(driver_id,day);
create function mt_private.mt_driver_add_expense(p_id uuid,p_day date,p_category text,p_cents integer) returns boolean language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_id is null or p_day is null or p_day>today or p_day<today-90 or p_category is null or p_category not in ('fuel','maintenance','insurance','parking','processing','other') or p_cents is null or p_cents not between 1 and 1000000 then raise exception 'Invalid expense';end if;
 insert into mt_private.driver_expenses(id,driver_id,day,category,cents) values(p_id,auth.uid(),p_day,p_category,p_cents) on conflict(id) do nothing;
 if not exists(select 1 from mt_private.driver_expenses where id=p_id and driver_id=auth.uid() and day=p_day and category=p_category and cents=p_cents and voided_at is null) then raise exception 'Expense conflict';end if;
 return true;
end;$$;
create function mt_private.mt_driver_void_expense(p_id uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 update mt_private.driver_expenses set voided_at=now() where id=p_id and driver_id=auth.uid() and voided_at is null;return found;
end;$$;
create function mt_private.mt_driver_set_minutes(p_day date,p_minutes integer) returns boolean language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_day is null or p_day>today or p_day<today-90 or p_minutes is null or p_minutes not between 0 and 1440 then raise exception 'Invalid hours';end if;
 insert into mt_private.driver_hours(driver_id,day,minutes) values(auth.uid(),p_day,p_minutes) on conflict(driver_id,day) do update set minutes=excluded.minutes;return true;
end;$$;
create function mt_private.mt_driver_pnl(p_start date,p_end date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_start is null or p_end is null or p_start>p_end or p_end>today or p_start<today-90 then raise exception 'Invalid report period';end if;
 return jsonb_build_object(
 'earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0),'hoc_cents',coalesce(sum(hoc_cents),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day between p_start and p_end),
 'miles_tenths',(select coalesce(sum(end_tenths-start_tenths),0) from mt_private.driver_mileage where driver_id=auth.uid() and day between p_start and p_end and voided_at is null),
 'minutes',(select coalesce(sum(minutes),0) from mt_private.driver_hours where driver_id=auth.uid() and day between p_start and p_end),
 'expenses',coalesce((select jsonb_agg(jsonb_build_object('id',id,'day',day,'category',category,'cents',cents) order by day,created_at) from mt_private.driver_expenses where driver_id=auth.uid() and day between p_start and p_end and voided_at is null),'[]'::jsonb));
end;$$;
create function public.mt_driver_add_expense(p_id uuid,p_day date,p_category text,p_cents integer) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_add_expense(p_id,p_day,p_category,p_cents); $$;
revoke all on function public.mt_driver_add_expense(uuid,date,text,integer) from public,anon,authenticated;
grant execute on function public.mt_driver_add_expense(uuid,date,text,integer) to authenticated;
revoke all on function mt_private.mt_driver_add_expense(uuid,date,text,integer) from public,anon,authenticated;
grant execute on function mt_private.mt_driver_add_expense(uuid,date,text,integer) to authenticated;
create function public.mt_driver_void_expense(p_id uuid) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_void_expense(p_id); $$;
revoke all on function public.mt_driver_void_expense(uuid) from public,anon,authenticated;
grant execute on function public.mt_driver_void_expense(uuid) to authenticated;
revoke all on function mt_private.mt_driver_void_expense(uuid) from public,anon,authenticated;
grant execute on function mt_private.mt_driver_void_expense(uuid) to authenticated;
create function public.mt_driver_set_minutes(p_day date,p_minutes integer) returns boolean language sql security invoker set search_path='' as $$ select mt_private.mt_driver_set_minutes(p_day,p_minutes); $$;
revoke all on function public.mt_driver_set_minutes(date,integer) from public,anon,authenticated;
grant execute on function public.mt_driver_set_minutes(date,integer) to authenticated;
revoke all on function mt_private.mt_driver_set_minutes(date,integer) from public,anon,authenticated;
grant execute on function mt_private.mt_driver_set_minutes(date,integer) to authenticated;
create function public.mt_driver_pnl(p_start date,p_end date) returns jsonb language sql security invoker set search_path='' as $$ select mt_private.mt_driver_pnl(p_start,p_end); $$;
revoke all on function public.mt_driver_pnl(date,date) from public,anon,authenticated;
grant execute on function public.mt_driver_pnl(date,date) to authenticated;
revoke all on function mt_private.mt_driver_pnl(date,date) from public,anon,authenticated;
grant execute on function mt_private.mt_driver_pnl(date,date) to authenticated;
