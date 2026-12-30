#!/usr/bin/env bash
# Prints the way back as one transaction: removes our objects and loads the snapshot in their place.
# The public schema itself stays, with its owner, permissions and extensions, so the ordinary database
# owner can run it. It connects to nothing. Only for a release with no new orders since. See RELEASE.md.
#
# The owner's default permissions would open up every object as it is made again, and a snapshot does not
# say so. They are set aside during the restore and put back exactly. If they, or anything outside our
# tables and functions, would end up different, nothing is changed.
set -euo pipefail
f="${1:-}"
[ -s "$f" ] && grep -q '^CREATE SCHEMA mt_private;$' "$f" && grep -q '^CREATE TABLE public.mi_tierra_orders ' "$f" || { echo 'Give the snapshot file taken before the release' >&2; exit 1; }
grep -q '^COPY public.mi_tierra_orders ' "$f" && grep -q '^GRANT ' "$f" || { echo 'The snapshot has no rows or no permissions in it. Take it with the command in RELEASE.md' >&2; exit 1; }
tail -n 12 "$f" | grep -q '^-- PostgreSQL database dump complete$' || { echo 'The snapshot is cut short' >&2; exit 1; }
echo '\set ON_ERROR_STOP on'
echo 'select quote_ident(current_user) as hoc_back_role \gset'
cat <<'SQL'
begin;
set local lock_timeout='10s';
set local search_path='';
-- Everything the restore must leave as it is: other schemas, what they hold, and all default permissions but mt_private's.
create temp view hoc_back_outside as
with ns as (select oid,nspname,nspowner,nspacl from pg_namespace where nspname not in ('mt_private','pg_catalog','information_schema') and nspname !~ '^pg_(toast|temp)'),
 other as (select * from ns where nspname<>'public'),
 rel as (select c.*,n.nspname||'.'||c.relname as full_name from pg_class c join other n on n.oid=c.relnamespace)
select 'schema' as kind,nspname::text as name,concat_ws(' ',nspowner::regrole,nspacl) as detail from ns
union all select 'default permissions',concat_ws(' ',d.defaclrole::regrole,d.defaclobjtype,coalesce(n.nspname,'everywhere')),(select string_agg(a::text,',' order by a::text) from unnest(d.defaclacl) a) from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace where n.nspname is distinct from 'mt_private'
union all select 'table or view',full_name,concat_ws(' ',relkind,relowner::regrole,relacl,reloptions,relrowsecurity,case when relkind in ('v','m') then pg_get_viewdef(oid) end) from rel
union all select 'column',r.full_name||'.'||a.attname,concat_ws(' ',format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attacl,pg_get_expr(d.adbin,d.adrelid)) from rel r join pg_attribute a on a.attrelid=r.oid and a.attnum>0 and not a.attisdropped left join pg_attrdef d on d.adrelid=r.oid and d.adnum=a.attnum
union all select 'rule on a table',r.full_name||'.'||c.conname,pg_get_constraintdef(c.oid) from rel r join pg_constraint c on c.conrelid=r.oid
union all select 'trigger',r.full_name||'.'||t.tgname,concat_ws(' ',pg_get_triggerdef(t.oid),t.tgenabled) from rel r join pg_trigger t on t.tgrelid=r.oid where not t.tgisinternal
union all select 'row policy',r.full_name||'.'||p.polname,concat_ws(' ',p.polcmd,p.polpermissive,p.polroles::regrole[],'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid)) from rel r join pg_policy p on p.polrelid=r.oid
union all select 'function',concat(n.nspname,'.',p.proname,'(',pg_get_function_identity_arguments(p.oid),')'),concat_ws(' ',p.proowner::regrole,p.proacl,p.proconfig,p.prosecdef,md5(p.prosrc)) from pg_proc p join other n on n.oid=p.pronamespace
union all select 'type',n.nspname||'.'||t.typname,concat_ws(' ',t.typowner::regrole,t.typacl) from pg_type t join other n on n.oid=t.typnamespace
union all select 'published table',concat(p.pubname,' ',n.nspname,'.',c.relname),concat_ws(' ',pg_get_expr(r.prqual,r.prrelid),r.prattrs) from pg_publication_rel r join pg_publication p on p.oid=r.prpubid join pg_class c on c.oid=r.prrelid join pg_namespace n on n.oid=c.relnamespace
union all select 'published schema',concat(p.pubname,' ',n.nspname),'' from pg_publication_namespace r join pg_publication p on p.oid=r.pnpubid join pg_namespace n on n.oid=r.pnnspid
union all select 'event trigger',e.evtname,concat_ws(' ',e.evtevent,e.evtfoid::regprocedure,e.evtenabled,e.evttags) from pg_event_trigger e
union all select 'extension',e.extname,concat_ws(' ',e.extversion,n.nspname) from pg_extension e join pg_namespace n on n.oid=e.extnamespace;
create temp table hoc_back_kept on commit drop as select * from pg_temp.hoc_back_outside;
create temp table hoc_back_defaults on commit drop as select defaclnamespace as ns,defaclobjtype as kind,defaclacl as acl from pg_default_acl where defaclrole=current_user::regrole and defaclnamespace in (0,'public'::regnamespace);
-- Sets one kind of default permission for the current role to exactly the list given.
create function pg_temp.hoc_back_default(p_ns oid,p_kind "char",p_want aclitem[]) returns void language plpgsql as $set$
declare place text:='alter default privileges '||case when p_ns=0 then '' else 'in schema '||p_ns::regnamespace end;what text:=case p_kind when 'r' then 'tables' when 'S' then 'sequences' when 'f' then 'functions' when 'T' then 'types' when 'n' then 'schemas' end;
 builtin aclitem[]:=case when p_ns=0 then acldefault(case when p_kind='S' then 's' else p_kind end,current_user::regrole) end;r record;
begin
 if what is null then raise exception 'Nothing was changed. Default permissions of an unknown kind: %',p_kind;end if;
 for r in select distinct x.grantee from aclexplode(coalesce((select d.defaclacl from pg_default_acl d where d.defaclrole=current_user::regrole and d.defaclnamespace=p_ns and d.defaclobjtype=p_kind),builtin)) x
 loop execute format('%s revoke all on %s from %s',place,what,case when r.grantee=0 then 'public' else r.grantee::regrole::text end);end loop;
 for r in select x.grantee,x.is_grantable,string_agg(x.privilege_type,',') as rights from aclexplode(p_want) x group by 1,2 order by 2
 loop execute format('%s grant %s on %s to %s%s',place,r.rights,what,case when r.grantee=0 then 'public' else r.grantee::regrole::text end,case when r.is_grantable then ' with grant option' else '' end);end loop;
end;$set$;
do $back$
declare r record;
begin
 for r in select * from pg_temp.hoc_back_defaults loop perform pg_temp.hoc_back_default(r.ns,r.kind,case when r.ns=0 then acldefault(case when r.kind='S' then 's' else r.kind end,current_user::regrole) end);end loop;
 if exists(select 1 from pg_default_acl where defaclrole=current_user::regrole and defaclnamespace in (0,'public'::regnamespace)) then raise exception 'Nothing was changed. The default permissions could not be set aside';end if;
end;$back$;
drop schema mt_private cascade;
do $back$
declare r record;
begin
 for r in select format('public.%I',c.relname) name,case c.relkind when 'v' then 'view' when 'm' then 'materialized view' when 'S' then 'sequence' else 'table' end kind from pg_class c
  where c.relnamespace='public'::regnamespace and c.relkind in ('r','p','v','m','S') and not exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype in ('e','a','i'))
 loop execute format('drop %s if exists %s cascade',r.kind,r.name);end loop;
 for r in select p.oid::regprocedure::text name from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind in ('f','p')
  and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e') and not exists(select 1 from pg_event_trigger e where e.evtfoid=p.oid)
 loop execute format('drop routine if exists %s cascade',r.name);end loop;
end;$back$;
-- The snapshot starts here.
SQL
# Leaves out what the kept public schema already has. Rows and function bodies pass through untouched.
# Permissions given by another role are given again as that role, which works only for a member of it.
awk '
copy { print; if ($0 == "\\.") copy=0; next }
body != "" { print; if (index($0,body)) body=""; next }
/^COPY .* FROM stdin;$/ { copy=1; print; next }
/^\\(un)?restrict / || /^CREATE SCHEMA public;$/ || /^ALTER SCHEMA public OWNER TO / || /^COMMENT ON SCHEMA public / || /^(GRANT|REVOKE) .* ON SCHEMA public (TO|FROM) / || /^ALTER DEFAULT PRIVILEGES .* IN SCHEMA public / { next }
/^SET SESSION AUTHORIZATION / { sub(/^SET SESSION AUTHORIZATION /,"SET LOCAL ROLE "); held=$0; next }
/^RESET SESSION AUTHORIZATION;$/ { if (held == "") print "SET LOCAL ROLE :hoc_back_role;"; held=""; next }
held != "" && $0 != "" { print held; held="" }
/^CREATE (FUNCTION|PROCEDURE) public\./ { sub(/^CREATE /,"CREATE OR REPLACE ") }
match($0,/^ +AS \$[^$]*\$/) { tag=substr($0,RSTART,RLENGTH); sub(/^ +AS /,"",tag); if (!index(substr($0,RSTART+RLENGTH),tag)) body=tag }
{ print }
' "$f"
cat <<'SQL'
-- The snapshot ends here.
do $back$
declare r record;wrong text;
begin
 for r in select * from pg_temp.hoc_back_defaults loop perform pg_temp.hoc_back_default(r.ns,r.kind,r.acl);end loop;
 select string_agg(distinct kind||' '||name,', ') into wrong from ((table pg_temp.hoc_back_kept except table pg_temp.hoc_back_outside) union all (table pg_temp.hoc_back_outside except table pg_temp.hoc_back_kept)) x;
 if wrong is not null then raise exception 'Nothing was changed. The restore would alter something outside our tables: %',left(wrong,900);end if;
end;$back$;
drop function pg_temp.hoc_back_default(oid,"char",aclitem[]);
drop view pg_temp.hoc_back_outside;
commit;
SQL
