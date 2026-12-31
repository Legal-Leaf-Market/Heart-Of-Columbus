#!/usr/bin/env bash
# Prints the way back as one transaction: removes our objects and loads the snapshot in their place.
# The public schema itself stays, with its owner, permissions and extensions, so the ordinary database
# owner can run it. It connects to nothing. Only for a release with no new orders since. See RELEASE.md.
#
#   release-rollback.sh SNAPSHOT STATE [EVENT_TRIGGER=FINGERPRINT ...]
#
# It refuses, with nothing changed, when anything outside public and mt_private depends on what it removes,
# when an event trigger is on that was not named here, when a permission cannot be given back, and when the
# result differs in any way from the state saved with the snapshot, or anything outside changed.
set -euo pipefail
export LC_ALL=C
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
no() { echo "$1" >&2; exit 1; }
f="${1:-}"; state="${2:-}"; [ $# -ge 2 ] && shift 2 || no 'Give the snapshot and the state file taken before the release'
[ -s "$f" ] && grep -q '^CREATE SCHEMA mt_private;$' "$f" && grep -q '^CREATE TABLE public.mi_tierra_orders ' "$f" || no 'Give the snapshot file taken before the release'
grep -q '^COPY public.mi_tierra_orders ' "$f" && grep -q '^GRANT ' "$f" || no 'The snapshot has no rows or no permissions in it. Take it with the command in RELEASE.md'
tail -n 12 "$f" | grep -q '^-- PostgreSQL database dump complete$' || no 'The snapshot is cut short'
[ -s "$state" ] && awk -F '\t' '
NR == 1 && $1 == "total" && NF == 6 { want=$3 }
NR == 2 && $1 == "start" && $3 == "state 1" { ok=1 }
NR > 2 { if ($1 != "row" || NF != 6 || $0 ~ /\r/) bad=1; if ($2 == "t" && $3 == "relation" && $4 == "public.mi_tierra_orders") ours=1 }
END { exit !(ok && ours && !bad && want == NR-2) }' "$state" || no 'The state file is missing, damaged or from another version. Take it with release-state.sql'
reviewed=''
for t in "$@"; do [[ "$t" =~ ^[A-Za-z0-9_]+=[0-9a-f]{32}$ ]] || no "Not an event trigger and its fingerprint from the preflight: $t"; reviewed="$reviewed${reviewed:+,}$t"; done
between() { awk -v a="-- <$1>" -v b="-- </$1>" '$0 == b { on=0; done=1 } on { print } $0 == a { on=1 } END { exit !done }' "$2"; }
before="$(between before "$here/release-preflight.sql")" && query="$(between state "$here/release-state.sql")" || no 'This script needs release-preflight.sql and release-state.sql beside it'

# Reads the snapshot the way psql does: rows, quotes, dollar quotes and comments pass through untouched. Only a whole
# statement can be left out or altered. It gives up on anything it does not know instead of guessing.
# Left out is what the kept public schema already has. Permissions given by another role are given again as that role.
read_snapshot() { awk '
function stop(why) { print "The snapshot has something this cannot read, line " NR ": " why > "/dev/stderr"; failed=1; exit 1 }
# Moves through one line and keeps track of what is open at its end: a quote, a comment or a statement.
function scan(line,  c, two, n, prev) {
  while (line != "") {
    if (open == "dollar") { n=index(line,tag); if (!n) return; line=substr(line,n+length(tag)); open=""; prev="x"; continue }
    if (open == "comment") { n=match(line,/\*\/|\/\*/); if (!n) return; two=substr(line,n,2); line=substr(line,n+2); depth+=(two == "/*" ? 1 : -1); if (!depth) open=""; prev=" "; continue }
    if (open == "single") { n=index(line,"\047"); if (!n) return; line=substr(line,n+1); open=""; prev="x"; continue }
    if (open == "double") { n=index(line,"\""); if (!n) return; line=substr(line,n+1); open=""; prev="x"; continue }
    if (open == "escape") { n=match(line,/[\\\047]/); if (!n) return; c=substr(line,n,1); if (c == "\\" || substr(line,n,2) == "\047\047") line=substr(line,n+2); else { line=substr(line,n+1); open=""; prev="x" } continue }
    if (!match(line,/[\047"$;\/-]/)) { if (line ~ /[^ \t]/) inside=1; return }
    if (RSTART > 1) { if (substr(line,1,RSTART-1) ~ /[^ \t]/) inside=1; prev=substr(line,RSTART-1,1); if (RSTART > 2) before=substr(line,RSTART-2,1); else before=" " } else before=prev
    c=substr(line,RSTART,1); n=RSTART; two=substr(line,n,2)
    if (two == "--") return
    if (two == "/*") { open="comment"; depth=1; line=substr(line,n+2); continue }
    if (c == ";" && atomic) { line=substr(line,n+1); prev=" "; continue }
    if (c == ";") { line=substr(line,n+1); inside=0; ended=1; prev=" "; if (line ~ /[^ \t]/ && line !~ /^[ \t]*--/) many=1; continue }
    inside=1
    if (c == "\047") { open=((prev == "E" || prev == "e") && n > 1 && before !~ /[A-Za-z0-9_$\200-\377]/ ? "escape" : "single"); line=substr(line,n+1); continue }
    if (c == "\"") { open="double"; line=substr(line,n+1); continue }
    if (c == "$" && !(n > 1 && prev ~ /[A-Za-z0-9_$\200-\377]/) && match(substr(line,n),/^\$([A-Za-z_\200-\377][A-Za-z0-9_\200-\377]*)?\$/)) { tag=substr(line,n,RLENGTH); line=substr(line,n+RLENGTH); open="dollar"; continue }
    prev=c; line=substr(line,n+1)
  }
}
copy { print; if ($0 == "\\.") copy=0; next }
{
  # A function written in standard SQL holds whole statements. It ends at a line that says END.
  if (open == "" && atomic && $0 == "END;") atomic=0
  else if (open == "" && inside && $0 ~ /^ *BEGIN ATOMIC$/) atomic=1
  start=(open == "" && !inside)
  if (start && $0 ~ /^\\/) { if ($0 !~ /^\\(un)?restrict [A-Za-z0-9]+$/) stop("a psql command"); next }
  if ($0 ~ /\r$/ && open == "") stop("Windows line ends")
  if (start && $0 ~ /^COPY .* FROM stdin;$/) { copy=1; print; next }
  # Only what pg_dump writes. A COMMIT, for one, would end the transaction half way.
  if (start && $0 !~ /^$|^--/ && $0 !~ /^(SET [a-z_]+ = |SET SESSION AUTHORIZATION |RESET SESSION AUTHORIZATION;$|SELECT pg_catalog\.(set_config|setval)\(|CREATE |ALTER |COMMENT ON |GRANT |REVOKE |REFRESH MATERIALIZED VIEW |SECURITY LABEL )/) stop("not a statement pg_dump writes")
  if (start && $0 ~ /^SET standard_conforming_strings = / && $0 !~ /= on;$/) stop("old style quotes")
  line=$0; leave=0; mark=0; many=0; ended=0
  if (start) {
    drop=($0 ~ /^CREATE SCHEMA public;$/ || $0 ~ /^ALTER SCHEMA public OWNER TO / || $0 ~ /^COMMENT ON SCHEMA public IS / || $0 ~ /^(GRANT|REVOKE) .* ON SCHEMA public (TO|FROM) / || $0 ~ /^ALTER DEFAULT PRIVILEGES .* IN SCHEMA public /)
    if ($0 ~ /^SET SESSION AUTHORIZATION /) { sub(/^SET SESSION AUTHORIZATION /,"SET LOCAL ROLE "); held=$0; mark=1 }
    else if ($0 ~ /^RESET SESSION AUTHORIZATION;$/) { if (held == "") print "SET LOCAL ROLE :hoc_back_role;"; held=""; mark=1 }
    else if ($0 ~ /^CREATE (FUNCTION|PROCEDURE) public\./) sub(/^CREATE /,"CREATE OR REPLACE ")
  }
  leave=drop; scan(line)
  if (many) stop("two statements on one line")
  if (mark) { if (inside || open != "") stop("a change of role over several lines"); next }
  if (leave) { if (open == "" && !inside) drop=0; next }
  if (held != "" && (inside || ended)) { print held; held="" }
  print
}
END { if (!failed && (copy || open != "" || inside || held != "")) { print "The snapshot ends in the middle of something" > "/dev/stderr"; exit 1 } }
' "$f"; }
# Once to check all of it, so a snapshot it cannot read prints nothing.
read_snapshot > /dev/null || exit 1

echo '\set ON_ERROR_STOP on'
echo 'select quote_ident(current_user) as hoc_back_role \gset'
echo 'begin;'
echo "set local lock_timeout='10s';"
echo "set local search_path='';"
echo "set local hoc.reviewed_event_triggers='$reviewed';"
cat <<SQL
-- Before anything is made or removed: is there a reason not to.
do \$hoc_back\$
declare wrong text;
begin
 select string_agg(problem,E'\n' order by problem) into wrong from (
$before
) b;
 if wrong is not null then raise exception E'Nothing was changed. %',left(wrong,1500);end if;
end;\$hoc_back\$;
create temp view hoc_back_state as
$query
;
SQL
cat <<'SQL'
create temp table hoc_back_kept on commit drop as select * from pg_temp.hoc_back_state where not ours;
create temp table hoc_back_want(part text,ours boolean,kind text,name text,detail text,expression text) on commit drop;
copy pg_temp.hoc_back_want from stdin;
SQL
cat "$state"
echo '\.'
cat <<'SQL'
-- The owner's default permissions would open up every object as it is made again, and a snapshot does not say so.
-- They are set aside during the restore and put back exactly.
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
  where c.relnamespace='public'::regnamespace and c.relkind in ('r','p','v','m','S') and not exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype in ('e','a','i') and (d.refclassid,d.refobjid)<>(d.classid,d.objid))
 loop execute format('drop %s if exists %s cascade',r.kind,r.name);end loop;
 for r in select p.oid::regprocedure::text name from pg_proc p where p.pronamespace='public'::regnamespace
  and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype in ('e','i')) and not exists(select 1 from pg_event_trigger e where e.evtfoid=p.oid)
 loop execute format('drop routine if exists %s cascade',r.name);end loop;
 for r in select format('public.%I',t.typname) name from pg_type t where t.typnamespace='public'::regnamespace and (t.typtype in ('d','e','r') or exists(select 1 from pg_class c where c.oid=t.typrelid and c.relkind='c'))
  and not exists(select 1 from pg_depend d where d.classid='pg_type'::regclass and d.objid=t.oid and d.deptype='e')
 loop execute format('drop type if exists %s cascade',r.name);end loop;
end;$back$;
-- The snapshot starts here.
SQL
read_snapshot
cat <<'SQL'
-- The snapshot ends here.
do $back$
declare r record;wrong text;
begin
 for r in select * from pg_temp.hoc_back_defaults loop perform pg_temp.hoc_back_default(r.ns,r.kind,r.acl);end loop;
 -- Outside: exactly as it was when this started, expressions included.
 select string_agg(distinct kind||' '||name,', ') into wrong from ((table pg_temp.hoc_back_kept except select * from pg_temp.hoc_back_state where not ours) union all (select * from pg_temp.hoc_back_state where not ours except table pg_temp.hoc_back_kept)) x;
 if wrong is not null then raise exception 'Nothing was changed. The restore would alter something outside our tables: %',left(wrong,900);end if;
 -- Ours: exactly as it was when the snapshot was taken. The wording of row policies counts too.
 -- Postgres may word other expressions differently after a restore, so those are compared afterwards, see RELEASE.md.
 select string_agg(distinct kind||' '||name,', ') into wrong from (
  (select kind,name,detail,case kind when 'row policy' then expression end from pg_temp.hoc_back_want where part='row' and ours except all select kind,name,coalesce(detail,''),case kind when 'row policy' then coalesce(expression,'') end from pg_temp.hoc_back_state where ours)
  union all (select kind,name,coalesce(detail,''),case kind when 'row policy' then coalesce(expression,'') end from pg_temp.hoc_back_state where ours except all select kind,name,detail,case kind when 'row policy' then expression end from pg_temp.hoc_back_want where part='row' and ours)) x;
 if wrong is not null then raise exception 'Nothing was changed. The result is not what was there before the release: %',left(wrong,900);end if;
end;$back$;
drop function pg_temp.hoc_back_default(oid,"char",aclitem[]);
drop view pg_temp.hoc_back_state;
commit;
SQL
