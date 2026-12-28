-- Apply after schema.sql and only on Mi Tierra's dedicated database.
create table if not exists public.mi_tierra_catering (
 id uuid primary key default gen_random_uuid(),
 request_id uuid unique not null,
 created_at timestamptz not null default now(),
 customer_name text not null check(length(customer_name) between 2 and 80),
 customer_email text not null check(length(customer_email) between 3 and 160),
 customer_phone text check(length(customer_phone)<=30),
 event_date date,
 guests integer not null check(guests between 1 and 2000),
 venue text not null check(length(venue)<=150),
 service text not null check(service in ('Wedding taco bar','Reception dinner','Late-night tacos','Rehearsal dinner')),
 notes text not null check(length(notes)<=800),
 crossroads boolean not null default false,
 status text not null default 'new' check(status in ('new','contacted','closed')),
 status_changed_at timestamptz,
 status_changed_by uuid references auth.users(id) on delete set null
);
alter table public.mi_tierra_catering enable row level security;
revoke all on public.mi_tierra_catering from public,anon,authenticated;
grant select on public.mi_tierra_catering to authenticated;
grant insert,select on public.mi_tierra_catering to service_role;
drop policy if exists mt_catering_staff_read on public.mi_tierra_catering;
create policy mt_catering_staff_read on public.mi_tierra_catering for select to authenticated using(public.mt_is_staff());
create or replace function public.mt_catering_status(p_id uuid,p_status text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not public.mt_is_staff() then raise exception 'staff only' using errcode='42501';end if;
 update public.mi_tierra_catering set status=p_status,status_changed_at=now(),status_changed_by=auth.uid()
 where id=p_id and ((status='new' and p_status='contacted') or (status='contacted' and p_status='closed'));
 return found;
end;
$$;
revoke all on function public.mt_catering_status(uuid,text) from public,anon;
grant execute on function public.mt_catering_status(uuid,text) to authenticated;
create index if not exists mt_catering_status_idx on public.mi_tierra_catering(status,created_at);
