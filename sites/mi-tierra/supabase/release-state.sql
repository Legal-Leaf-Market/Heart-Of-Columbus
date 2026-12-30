-- Read only. Lists what exists and who may use it, never a row of data. Run it with psql right after the snapshot and
-- keep the output with it. The way back compares itself with that list before it commits. See RELEASE.md.
\set ON_ERROR_STOP on
begin transaction isolation level repeatable read read only;
set local search_path='';
copy (
with x as (
-- <state>
with
-- <located>
-- Which schema each object really lives in. Whatever is not listed here belongs to no schema, so it counts as outside.
 located(c,o,ns) as (select 'pg_class'::regclass::oid,oid,relnamespace from pg_class union all select 'pg_proc'::regclass,oid,pronamespace from pg_proc union all select 'pg_type'::regclass,oid,typnamespace from pg_type
  union all select 'pg_constraint'::regclass,oid,connamespace from pg_constraint union all select 'pg_rewrite'::regclass,w.oid,r.relnamespace from pg_rewrite w join pg_class r on r.oid=w.ev_class
  union all select 'pg_trigger'::regclass,t.oid,coalesce(f.connamespace,r.relnamespace) from pg_trigger t join pg_class r on r.oid=t.tgrelid left join pg_constraint f on t.tgisinternal and f.oid=t.tgconstraint
  union all select 'pg_policy'::regclass,p.oid,r.relnamespace from pg_policy p join pg_class r on r.oid=p.polrelid union all select 'pg_attrdef'::regclass,a.oid,r.relnamespace from pg_attrdef a join pg_class r on r.oid=a.adrelid
  union all select 'pg_statistic_ext'::regclass,oid,stxnamespace from pg_statistic_ext union all select 'pg_operator'::regclass,oid,oprnamespace from pg_operator union all select 'pg_opclass'::regclass,oid,opcnamespace from pg_opclass union all select 'pg_opfamily'::regclass,oid,opfnamespace from pg_opfamily
  union all select 'pg_amop'::regclass,x.oid,f.opfnamespace from pg_amop x join pg_opfamily f on f.oid=x.amopfamily union all select 'pg_amproc'::regclass,x.oid,f.opfnamespace from pg_amproc x join pg_opfamily f on f.oid=x.amprocfamily
  union all select 'pg_collation'::regclass,oid,collnamespace from pg_collation union all select 'pg_conversion'::regclass,oid,connamespace from pg_conversion union all select 'pg_ts_config'::regclass,oid,cfgnamespace from pg_ts_config union all select 'pg_ts_dict'::regclass,oid,dictnamespace from pg_ts_dict
  union all select 'pg_ts_parser'::regclass,oid,prsnamespace from pg_ts_parser union all select 'pg_ts_template'::regclass,oid,tmplnamespace from pg_ts_template
  union all select 'pg_default_acl'::regclass,oid,nullif(defaclnamespace,0) from pg_default_acl union all select 'pg_namespace'::regclass,oid,oid from pg_namespace),
-- </located>
ns as (select oid,nspname::text as name,nspowner,nspacl,nspname in ('public','mt_private') as ours from pg_namespace where nspname not in ('pg_catalog','information_schema') and nspname !~ '^pg_(toast|temp)'),
 rel as (select c.*,n.name||'.'||c.relname as full_name,n.ours from pg_class c join ns n on n.oid=c.relnamespace),
 -- A permission list in a fixed order, with who gave each one. An empty list and the built in one read the same.
 acl(k,o,owner,list) as (select 'c',oid,relowner,coalesce(relacl,acldefault(case when relkind='S' then 's'::"char" else 'r'::"char" end,relowner)) from pg_class
  union all select 'p',oid,proowner,coalesce(proacl,acldefault('f',proowner)) from pg_proc union all select 't',oid,typowner,coalesce(typacl,acldefault('T',typowner)) from pg_type
  union all select 'n',oid,nspowner,coalesce(nspacl,acldefault('n',nspowner)) from pg_namespace),
 may as (select k,o,concat('owner ',owner::regrole,' ',(select string_agg(concat(case when a.grantee=0 then 'PUBLIC' else a.grantee::regrole::text end,' ',a.privilege_type,case when a.is_grantable then '*' end,' from ',a.grantor::regrole),', ' order by a.grantee::regrole::text,a.privilege_type,a.grantor::regrole::text) from aclexplode(list) a)) as who from acl)
select n.ours,'schema' as kind,n.name as name,may.who as detail,'' as expression from ns n join may on may.k='n' and may.o=n.oid
union all select n.name is not distinct from 'mt_private','default permissions',concat_ws(' ',d.defaclrole::regrole,d.defaclobjtype,coalesce(n.name,'everywhere')),(select string_agg(a::text,', ' order by a::text) from unnest(d.defaclacl) a),'' from pg_default_acl d left join ns n on n.oid=d.defaclnamespace
union all select r.ours,'relation',r.full_name,concat_ws(' ',r.relkind,may.who,'row security',r.relrowsecurity,r.relforcerowsecurity,r.relpersistence,r.relispartition,r.reloptions),case when r.relkind in ('v','m') then pg_get_viewdef(r.oid) else pg_get_expr(r.relpartbound,r.oid) end from rel r join may on may.k='c' and may.o=r.oid
union all select r.ours,'column',r.full_name||'.'||a.attname,concat_ws(' ',format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,a.atthasdef,a.attcollation::regcollation,(select string_agg(l::text,', ' order by l::text) from unnest(a.attacl) l)),pg_get_expr(d.adbin,d.adrelid) from rel r join pg_attribute a on a.attrelid=r.oid and a.attnum>0 and not a.attisdropped left join pg_attrdef d on d.adrelid=r.oid and d.adnum=a.attnum
union all select n.ours,'rule',concat(n.name,'.',c.conname,' on ',c.conrelid::regclass,c.contypid::regtype),concat_ws(' ',c.contype,c.convalidated,c.condeferrable,c.condeferred,c.confrelid::regclass),pg_get_constraintdef(c.oid) from pg_constraint c join ns n on n.oid=c.connamespace
union all select r.ours,'index',i.indexrelid::regclass::text,concat_ws(' ',r.full_name,i.indisunique,i.indisprimary,i.indisvalid,i.indpred is not null),pg_get_indexdef(i.indexrelid) from rel r join pg_index i on i.indrelid=r.oid
union all select r.ours,'trigger',r.full_name||'.'||t.tgname,concat_ws(' ',t.tgenabled,t.tgtype,t.tgfoid::regprocedure,t.tgqual is not null),pg_get_triggerdef(t.oid) from rel r join pg_trigger t on t.tgrelid=r.oid where not t.tgisinternal
union all select r.ours,'row policy',r.full_name||'.'||p.polname,concat_ws(' ',p.polcmd,p.polpermissive,(select string_agg(case when x=0 then 'PUBLIC' else x::regrole::text end,',' order by x::regrole::text) from unnest(p.polroles) x),p.polqual is not null,p.polwithcheck is not null),concat_ws(' check ',pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid)) from rel r join pg_policy p on p.polrelid=r.oid
union all select r.ours,'rewrite rule',r.full_name||'.'||w.rulename,concat_ws(' ',w.ev_type,w.ev_enabled,w.is_instead),case when w.rulename='_RETURN' then '' else pg_get_ruledef(w.oid) end from rel r join pg_rewrite w on w.ev_class=r.oid
union all select n.ours,'function',p.oid::regprocedure::text,concat_ws(' ',p.prokind,may.who,p.proconfig,p.prosecdef,p.provolatile,p.proleakproof,p.proisstrict,p.proretset,p.prorettype::regtype,p.prolang::regproc is null,md5(concat(p.prosrc,p.probin))),case when p.prokind in ('f','p') then md5(pg_get_functiondef(p.oid)) end from pg_proc p join ns n on n.oid=p.pronamespace join may on may.k='p' and may.o=p.oid
union all select n.ours,'type',t.oid::regtype::text,concat_ws(' ',t.typtype,may.who,t.typnotnull,t.typbasetype::regtype,(select string_agg(e.enumlabel,',' order by e.enumsortorder) from pg_enum e where e.enumtypid=t.oid)),t.typdefault from pg_type t join ns n on n.oid=t.typnamespace join may on may.k='t' and may.o=t.oid
union all select r.ours,'sequence',r.full_name,concat_ws(' ',s.seqtypid::regtype,s.seqstart,s.seqincrement,s.seqmin,s.seqmax,s.seqcache,s.seqcycle),'' from rel r join pg_sequence s on s.seqrelid=r.oid
union all select r.ours,'comment',concat_ws('.',r.full_name,a.attname),md5(d.description),'' from rel r join pg_description d on d.classoid='pg_class'::regclass and d.objoid=r.oid left join pg_attribute a on a.attrelid=r.oid and a.attnum=d.objsubid and d.objsubid<>0
union all select n.ours,'comment',p.oid::regprocedure::text,md5(d.description),'' from pg_proc p join ns n on n.oid=p.pronamespace join pg_description d on d.classoid='pg_proc'::regclass and d.objoid=p.oid
union all select false,'published table',concat(p.pubname,' ',n.name,'.',c.relname),r.prattrs::text,pg_get_expr(r.prqual,r.prrelid) from pg_publication_rel r join pg_publication p on p.oid=r.prpubid join pg_class c on c.oid=r.prrelid join ns n on n.oid=c.relnamespace
union all select false,'published schema',concat(p.pubname,' ',n.name),'','' from pg_publication_namespace r join pg_publication p on p.oid=r.pnpubid join ns n on n.oid=r.pnnspid
union all select false,'event trigger',e.evtname,concat_ws(' ',e.evtevent,e.evtfoid::regprocedure,e.evtenabled,e.evttags),'' from pg_event_trigger e
union all select false,'extension',e.extname,concat_ws(' ',e.extversion,n.name),'' from pg_extension e join ns n on n.oid=e.extnamespace
-- Every other kind of object too, by name alone, so none can appear or disappear unseen.
union all select coalesce(m.nspname in ('public','mt_private'),false),'object',i.type||' '||i.identity,'','' from (select distinct classid c,objid o from pg_depend where classid not in ('pg_class'::regclass,'pg_trigger'::regclass,'pg_amop'::regclass,'pg_amproc'::regclass)) d left join located l using(c,o) left join pg_namespace m on m.oid=l.ns cross join lateral pg_identify_object(d.c,d.o,0) i
 where i.identity is not null and coalesce(m.nspname,'') not in ('pg_catalog','information_schema') and coalesce(m.nspname,'') !~ '^pg_(toast|temp)'
-- </state>
)
select 'start' as part,false as ours,'state 1' as kind,'' as name,'' as detail,'' as expression
union all select 'row',ours,kind,name,coalesce(detail,''),coalesce(expression,'') from x
union all select 'total',false,(select count(*) from x)::text,'','','' order by 1 desc,2,3,4
) to stdout;
rollback;
