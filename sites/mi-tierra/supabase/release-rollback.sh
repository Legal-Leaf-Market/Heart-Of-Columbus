#!/usr/bin/env bash
# Prints the way back as one transaction: removes our objects and loads the snapshot in their place.
# The public schema itself stays, with its owner, permissions and extensions, so the ordinary database
# owner can run it. It connects to nothing. Only for a release with no new orders since. See RELEASE.md.
set -euo pipefail
[ -s "${1:-}" ] && grep -q '^CREATE SCHEMA mt_private;$' "$1" && grep -q '^CREATE TABLE public.mi_tierra_orders ' "$1" || { echo 'Give the snapshot file taken before the release' >&2; exit 1; }
echo '\set ON_ERROR_STOP on'
cat <<'SQL'
begin;
set local lock_timeout='10s';
drop schema mt_private cascade;
do $back$
declare r record;
begin
 for r in select c.oid::regclass name,case c.relkind when 'v' then 'view' when 'm' then 'materialized view' when 'S' then 'sequence' else 'table' end kind from pg_class c
  where c.relnamespace='public'::regnamespace and c.relkind in ('r','p','v','m','S') and not exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype in ('e','a','i'))
 loop if to_regclass(r.name::text) is not null then execute format('drop %s %s cascade',r.kind,r.name);end if;end loop;
 for r in select p.oid::regprocedure name from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind in ('f','p')
  and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e') and not exists(select 1 from pg_event_trigger e where e.evtfoid=p.oid)
 loop execute format('drop routine if exists %s cascade',r.name);end loop;
end;$back$;
SQL
grep -vE '^\\(un)?restrict |^CREATE SCHEMA public;$|^ALTER SCHEMA public OWNER TO |^COMMENT ON SCHEMA public |^(GRANT|REVOKE) .* ON SCHEMA public (TO|FROM) |^ALTER DEFAULT PRIVILEGES .* IN SCHEMA public ' "$1" | sed -E 's/^CREATE (FUNCTION|PROCEDURE) public\./CREATE OR REPLACE \1 public./'
echo 'commit;'
