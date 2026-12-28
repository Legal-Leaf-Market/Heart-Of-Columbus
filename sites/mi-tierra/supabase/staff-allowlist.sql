-- Allow a verified Auth account at the exact owner-approved restaurant address.
-- No accounts are created in SQL. Use Supabase Auth's supported invite/create flow.
create table if not exists mt_private.staff_invited (
 email text primary key check(email=lower(email))
);
alter table mt_private.staff_invited enable row level security;
revoke all on mt_private.staff_invited from public,anon,authenticated;
create or replace function mt_private.mt_is_staff() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.mi_tierra_staff where user_id=auth.uid())
 or exists (select 1 from auth.users u join mt_private.staff_invited i on lower(u.email)=i.email where u.id=auth.uid() and u.email_confirmed_at is not null);
$$;
insert into mt_private.staff_invited(email) values('mitierra@heartofcolumbus.shop') on conflict do nothing;
