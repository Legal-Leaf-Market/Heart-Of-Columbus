-- Disposable PostgreSQL only: minimal Supabase Auth roles/uid contract.
\set ON_ERROR_STOP on
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key,email text not null,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated,service_role;
grant execute on function auth.uid() to anon,authenticated,service_role;
grant usage on schema public to anon,authenticated,service_role;
-- Supabase's service role can access public tables and sequences. Browser
-- roles receive only explicit grants in the migrations plus RLS.
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage,select on sequences to service_role;
insert into auth.users values
 ('00000000-0000-4000-8000-000000000001','mitierra@heartofcolumbus.shop',now()),
 ('00000000-0000-4000-8000-000000000002','cookie@example.test',now()),
 ('00000000-0000-4000-8000-000000000003','pizza@example.test',now()),
 ('00000000-0000-4000-8000-000000000004','jake@heartofcolumbus.shop',now()),
 ('00000000-0000-4000-8000-000000000005','unapproved@example.test',now()),
 ('00000000-0000-4000-8000-000000000006','unconfirmed@example.test',null);
create schema test;
grant usage on schema test to anon,authenticated,service_role;
create function test.assert_true(p_ok boolean,p_label text) returns void language plpgsql as $$ begin if p_ok is distinct from true then raise exception 'FAIL: %',p_label;end if;raise notice 'PASS: %',p_label;end $$;
create function test.expect_error(p_sql text,p_label text) returns void language plpgsql as $$ begin begin execute p_sql;exception when others then raise notice 'PASS denied: % (%)',p_label,sqlstate;return;end;raise exception 'FAIL unexpectedly allowed: %',p_label;end $$;
