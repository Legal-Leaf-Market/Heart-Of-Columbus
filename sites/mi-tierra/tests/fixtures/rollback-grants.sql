-- SYNTHETIC. Two small schemas for the rollback permission test, made by an ordinary owner. No real structure or data.
-- Broad default permissions, as many hosting platforms set them, and objects that were then closed by hand.
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;
alter default privileges in schema public grant all on functions to anon,authenticated,service_role;
alter default privileges in schema public grant select on tables to hoc_back_other with grant option;
alter default privileges grant usage on schemas to authenticated;
alter default privileges revoke execute on functions from public;
alter default privileges grant usage on types to service_role;
create schema mt_private;
revoke all on schema mt_private from authenticated;
alter default privileges in schema mt_private grant select on tables to service_role;
create type mt_private.kind as enum ('a','b');
create domain mt_private.short as text check(length(value)<9);
revoke all on type mt_private.short from public;
create table public.mi_tierra_orders(id integer primary key,name text,secret text);
revoke all on public.mi_tierra_orders from anon,authenticated,hoc_back_other;
grant select(id,name) on public.mi_tierra_orders to authenticated;
insert into public.mi_tierra_orders values(1,'Pretend','x');
create table public.open_menu(id serial primary key,item text);
create table public.lines(line text);
revoke all on public.lines from anon,authenticated,service_role,hoc_back_other;
-- Rows and a function body that look like the lines the restore filters out. They must survive.
insert into public.lines values('CREATE SCHEMA public;'),('CREATE FUNCTION public.fake() RETURNS void'),('GRANT ALL ON SCHEMA public TO anon;'),('RESET SESSION AUTHORIZATION;');
create sequence public.ticket;
revoke all on sequence public.ticket from anon,authenticated;
create function public.closed() returns text language sql as $f$select '
CREATE SCHEMA public;
CREATE FUNCTION public.fake() RETURNS void
GRANT ALL ON SCHEMA public TO anon;
'::text$f$;
revoke all on function public.closed() from public,anon,authenticated;
create function public.opened() returns integer language sql as 'select 1';
grant execute on function public.opened() to public;
create view public.names as select id,name from public.mi_tierra_orders;
revoke all on public.names from anon,authenticated,hoc_back_other;
create table mt_private.ledger(id integer primary key,kind mt_private.kind,note mt_private.short);
create function mt_private.inside() returns integer language sql as 'select 2';
revoke all on function mt_private.inside() from public;
alter table public.mi_tierra_orders enable row level security;
create policy own on public.mi_tierra_orders for select to authenticated using(true);
create table mt_private.links(id integer references public.mi_tierra_orders(id));
