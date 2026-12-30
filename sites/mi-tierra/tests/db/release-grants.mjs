// The rollback on a small synthetic database whose owner hands out broad default permissions. Everything here is
// made up. The owner signs in as an ordinary role. Disposable database only.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {back,lines,lit,proof,read,rig} from './release-lib.mjs';
const argv=process.argv.slice(2),DB='hoc_release_grants',{go,sql,owner,dump,permissions,state,PASSWORD}=rig(argv,DB,'hoc_back_owner'),dir=mkdtempSync(join(tmpdir(),'hoc-grants-'));
const fixture=lines(readFileSync(new URL('../fixtures/rollback-grants.sql',import.meta.url),'utf8')),snapshot=()=>go('pg_dump',DB,['--schema=public','--schema=mt_private'],undefined,'hoc_back_owner');
const save=(name,text)=>{const f=join(dir,name);writeFileSync(f,text);return f},make=(text,list=saved,...named)=>back(save('before.sql',text),save('state.txt',list),...named),restore=(text,...more)=>{const r=make(text,...more);assert.equal(r.status,0,r.stderr);return r.stdout};
// What a release might do: new objects, a function made again with other permissions, and one replaced.
const RELEASE=`create type public.fresh as enum('x');create domain public.fresh_too as text;create table public.extra(id integer);create table mt_private.extra(id integer);drop function public.closed();create function public.closed() returns text language sql as 'select null::text';create or replace function public.opened() returns integer language sql as 'select 9';grant select on public.lines to anon;`;
// Only the lines of the check that are about the way back matter here.
const CHECK=read('release-preflight.sql');
let before,allowed,copy,saved;
// The check before a release warns about whatever would make the way back refuse.
const check=()=>owner(DB,CHECK),warned=()=>/^review\|the rollback will refuse/m.test(check());
const same=()=>{assert.equal(permissions(),allowed);assert.equal(state(),saved);assert.equal(dump(DB),before)};
const refused=(text,why)=>{const now=[state(),permissions()];assert.throws(()=>owner(DB,text),why);assert.deepEqual([state(),permissions()],now,'nothing changed')};
await proof('the synthetic owner is an ordinary role, with broad default permissions and objects closed by hand',()=>{
 sql('postgres',`drop database if exists ${DB}`);sql('postgres',`do $$ declare r text;begin foreach r in array array['anon','authenticated','service_role','hoc_back_owner','hoc_back_other','hoc_back_admin'] loop if not exists(select 1 from pg_roles where rolname=r) then execute format('create role %I',r);end if;end loop;end $$;alter role hoc_back_owner login password ${lit(PASSWORD)};`);
 sql('postgres',`create database ${DB} owner hoc_back_owner`);sql(DB,`create schema elsewhere;create table elsewhere.people(id integer);alter table elsewhere.people enable row level security;create extension pgcrypto schema public;grant create on schema public to hoc_back_admin;alter default privileges for role hoc_back_admin in schema public grant all on tables to anon;`);
 assert.equal(owner(DB,`select rolsuper or rolbypassrls or session_user<>current_user from pg_roles where rolname=current_user`),'f');owner(DB,fixture);
 // Someone else passes on a permission, so who gave it matters too.
 sql(DB,'grant hoc_back_other to hoc_back_owner;set role hoc_back_other;grant select on public.open_menu to service_role;');
 before=dump(DB);allowed=permissions();copy=snapshot();saved=state();
 for(const l of ['relation mi_tierra_orders owner hoc_back_owner anon','relation ticket owner hoc_back_owner anon','function closed() owner hoc_back_owner anon'])assert.ok(!allowed.includes(l),l);
 assert.match(allowed,/relation open_menu owner hoc_back_owner service_role SELECT f from hoc_back_other/);assert.match(copy,/^SET SESSION AUTHORIZATION hoc_back_other;$/m);
});
await proof('the way back restores every permission, who gave it and every default, as the ordinary owner',()=>{
 owner(DB,RELEASE);assert.notEqual(permissions(),allowed);owner(DB,restore(copy));same();
 // Once more, straight after. A new object gets the same broad permissions as it did before.
 owner(DB,restore(copy));same();owner(DB,'create table public.later(id integer)');assert.match(permissions(),/relation later owner hoc_back_owner anon SELECT/);owner(DB,'drop table public.later');
});
await proof('without that step closed objects would be opened, and the restore sees it before it commits',()=>{
 const whole=restore(copy),plain=whole.replace(/ for r in select \* from pg_temp\.hoc_back_defaults loop perform pg_temp\.hoc_back_default\(r\.ns,r\.kind,case[^\n]*\n if exists[^\n]*\n/,' null;\n');assert.notEqual(plain,whole);
 refused(plain,/not what was there before the release: .*relation public\.mi_tierra_orders/);
 // The same without that last look, to show what it is there for.
 const blind=plain.replace(/ if wrong is not null then raise exception 'Nothing was changed\. The result[^\n]*\n/,'\n');assert.notEqual(blind,plain);
 owner(DB,blind);const now=permissions();for(const l of ['relation mi_tierra_orders owner hoc_back_owner anon SELECT','relation ticket owner hoc_back_owner anon USAGE','function closed() owner hoc_back_owner anon EXECUTE','schema mt_private owner hoc_back_owner authenticated USAGE'])assert.ok(now.includes(l),l);
 owner(DB,whole);same();
});
await proof('rows, function bodies, comments and defaults that look like schema commands come back unchanged',()=>{
 assert.equal(owner(DB,'select count(*) from public.lines'),'4');assert.match(owner(DB,'select public.closed()'),/CREATE FUNCTION public\.fake\(\)/);
 assert.equal(owner(DB,"select obj_description('public.lines'::regclass)").split('\n').length,5);assert.match(owner(DB,"select pg_get_expr(adbin,adrelid) from pg_attrdef where adrelid='public.lines'::regclass"),/CREATE FUNCTION public\.fake/);same();
});
await proof('a restore that fails part way, or a damaged snapshot, changes nothing',()=>{
 owner(DB,RELEASE);const whole=restore(copy),end='-- The snapshot ends here.';assert.equal(whole.split(end).length,2);
 refused(whole.replace(end,'select 1/0;\n'+end),/division by zero/);refused(whole.replace('\ncommit;','\nselect 1/0;\ncommit;'),/division by zero/);
 refused(whole.replace(end,"alter default privileges in schema public grant all on types to anon;\n"+end),/would alter something outside our tables: default permissions/);
 const end2='--\n-- PostgreSQL database dump complete\n--\n',refuse=(text,why,...more)=>{const r=make(text,...more);assert.notEqual(r.status,0);assert.match(r.stderr,why);assert.equal(r.stdout,'','nothing is printed')};
 refuse(copy.slice(0,copy.length/2),/cut short|no permissions/);refuse(copy.slice(0,-200),/cut short/);refuse(copy.replaceAll('\n','\r\n'),/snapshot file/);refuse(copy.replace(/^GRANT .*\n/gm,''),/no permissions/);refuse(go('pg_dump',DB,['--schema-only','--schema=public','--schema=mt_private']),/no rows/);
 refuse(copy.replace(end2,"SELECT pg_catalog.setval('open\n"+end2),/middle of something/);refuse(copy.replace(end2,'SELECT pg_catalog.setval($a$ open\n'+end2),/middle of something/);refuse(copy.replace(end2,'CREATE /* open\n'+end2),/middle of something/);
 refuse(copy.replace(end2,'\\! echo hello\n'+end2),/psql command/);refuse(copy.replace(end2,'SET a = 1; GRANT ALL ON SCHEMA public TO anon;\n'+end2),/two statements/);refuse(copy.replace('SET standard_conforming_strings = on;','SET standard_conforming_strings = off;'),/old style quotes/);
 // Quotes in every form it can meet, each closed where Postgres closes it.
 for(const q of ["E'a''b\\'c;'","'a\\'","E'\\\\'","$a$ $b$ ' $a$",'"odd "" name;"',"'--'","/* a /* b */ ; ' */ 1","U&'x'","type'x'"]){const r=make(copy.replace(end2,`SELECT pg_catalog.setval(${q});\n`+end2));assert.equal(r.status,0,q+' '+r.stderr);assert.ok(r.stdout.includes(q))}
 // Anything that could end the transaction, or that pg_dump would never write.
 for(const q of ['COMMIT;','commit;',' COMMIT;','/* x */ COMMIT;','END;','ROLLBACK;','ABORT;','BEGIN;','START TRANSACTION;','PREPARE TRANSACTION \'x\';','SET TRANSACTION READ ONLY;','SELECT 1;','DROP TABLE public.lines;','DO $$begin end$$;','CALL x();','COPY public.lines FROM PROGRAM \'x\';','DELETE FROM public.lines;'])refuse(copy.replace(end2,q+'\n'+end2),/not a statement pg_dump writes/);
 // The saved list: missing, cut, from elsewhere, or no longer true.
 for(const bad of ['',saved.split('\n').slice(0,-3).join('\n')+'\n',saved.replace('state 1','state 9'),saved.replaceAll('\n','\r\n'),copy])refuse(copy,/state file/,bad);
 const other=saved.replace(/^(row\tt\trelation\tpublic\.lines\t.*)row security f/m,'$1row security t');assert.notEqual(other,saved);refused(restore(copy,other),/not what was there before the release: relation public\.lines/);
 assert.notEqual(back(save('before.sql',copy)).status,0);refuse(copy,/fingerprint/,saved,"x'; drop");
 owner(DB,whole);same();
});
await proof('anything in another schema that depends on ours, however far away, stops it before a thing is removed',()=>{
 const whole=restore(copy);assert.ok(!warned(),check());
 for(const [put,take,why] of [
  ['create function public.hook() returns trigger language plpgsql as $$begin return new;end$$;create trigger hook before insert on elsewhere.people for each row execute function public.hook()','drop function public.hook() cascade','trigger hook on table elsewhere.people'],
  ['create view elsewhere.menu as select item from public.open_menu;create view elsewhere.far as select * from elsewhere.menu','drop view elsewhere.menu cascade','view elsewhere.far'],
  ['create materialized view elsewhere.kept as select item from public.open_menu','drop materialized view elsewhere.kept','materialized view elsewhere.kept'],
  ['create rule also as on insert to elsewhere.people do also insert into public.log values(new.id)','drop rule also on elsewhere.people','rule also on table elsewhere.people'],
  ['create domain elsewhere.positive as integer check(public.used(value))','drop domain elsewhere.positive','constraint positive_check'],
  ['create statistics elsewhere.st on (public.used(id)),id from elsewhere.people','drop statistics elsewhere.st','statistics object elsewhere.st'],
  ['create operator elsewhere.### (function=public.used,rightarg=integer)','drop operator elsewhere.### (none,integer)','operator elsewhere.###'],
  ['create type elsewhere.box as (v integer);create function public.cast_box(elsewhere.box) returns boolean language sql as \'select true\';create cast(elsewhere.box as boolean) with function public.cast_box(elsewhere.box)','drop type elsewhere.box cascade','cast from elsewhere.box to boolean'],
  ['create statistics public.st on id,(id+1) from elsewhere.people','drop statistics public.st','its table is in another schema: statistics object st'],
  ['create index used on elsewhere.people(public.used(id))','drop index elsewhere.used','index elsewhere.used'],
  ['create policy mine on elsewhere.people using(public.used(id))','drop policy mine on elsewhere.people','policy mine on table elsewhere.people'],
  ['alter table elsewhere.people add constraint fine check(public.used(id))','alter table elsewhere.people drop constraint fine','constraint fine on table elsewhere.people'],
  ['alter table elsewhere.people add column shade public.colour','alter table elsewhere.people drop column shade','table elsewhere.people'],
  ['alter table elsewhere.people add column seen boolean default public.used(1)','alter table elsewhere.people drop column seen','default value for column seen'],
  ['create table elsewhere.child() inherits(public.log)','drop table elsewhere.child','table elsewhere.child'],
  ['create function elsewhere.std() returns boolean language sql begin atomic select public.used(1);end','drop function elsewhere.std()','function elsewhere.std()'],
  ['create function elsewhere.takes(public.colour) returns integer language sql as \'select 1\'','drop function elsewhere.takes(public.colour)','function elsewhere.takes'],
  ['create aggregate elsewhere.tot(integer)(sfunc=int4pl,stype=integer,finalfunc=public.used)','drop aggregate elsewhere.tot(integer)','elsewhere.tot'],
  ['create publication hoc_live for table public.open_menu where (id>0)','drop publication hoc_live','publication of table open_menu in publication hoc_live'],
  ['create publication hoc_live for tables in schema mt_private','drop publication hoc_live','publication of schema mt_private'],
  ['create operator public.### (function=int4um,rightarg=integer)','drop operator public.### (none,integer)','cannot replace this in public: operator ###'],
  ['create text search dictionary public.words(template=simple)','drop text search dictionary public.words','cannot replace this in public: text search dictionary words']]){
  sql(DB,put);
  const flat=t=>t.replaceAll('public.','');let seen='';refused(whole,e=>{seen=flat(e.message);return true});assert.ok(seen.includes(flat(why)),why+' in '+seen);assert.ok(!seen.includes('drop cascades'),'it stopped before removing anything');assert.ok(flat(check()).includes(flat(why)),'the check says so first: '+why);
  sql(DB,take)}
 assert.ok(!warned());same();
});
await proof('an event trigger stops it until it is named, and what it does is still seen before the commit',()=>{
 const add=(name,body,event='ddl_command_end')=>sql(DB,`create function elsewhere.${name}() returns event_trigger language plpgsql as $$${body}$$;create event trigger ${name} on ${event} execute function elsewhere.${name}();`),print=name=>check().match(new RegExp('reviewed: ('+name+'=[0-9a-f]{32}), on '))?.[1],off=name=>sql(DB,`drop function elsewhere.${name}() cascade`);
 add('quiet','begin notify hoc_reload;end');const quiet=print('quiet');assert.ok(quiet);refused(restore(copy),/an event trigger is on and has to be reviewed: quiet=/);
 refused(restore(copy,saved,'quiet='+'0'.repeat(32)),/has to be reviewed/);
 owner(DB,restore(copy,saved,quiet));off('quiet');same();
 add('quiet','begin null;end');refused(restore(copy,saved,quiet),/has to be reviewed/);sql(DB,'alter event trigger quiet disable');assert.ok(!warned());owner(DB,restore(copy));off('quiet');same();
 for(const [name,body,why] of [['opens',"declare r record;begin for r in select object_identity i from pg_event_trigger_ddl_commands() where command_tag='CREATE TABLE' and schema_name='public' loop execute 'grant select on '||r.i||' to anon';end loop;end",/not what was there before the release: .*relation public\.lines/],
  ['locks',"declare r record;begin for r in select object_identity i from pg_event_trigger_ddl_commands() where command_tag='CREATE TABLE' and schema_name='public' loop execute 'alter table '||r.i||' enable row level security';end loop;end",/not what was there before the release: .*relation public\.lines/],
  ['widens',"begin if exists(select 1 from pg_event_trigger_ddl_commands() where command_tag='CREATE POLICY') then alter policy own on public.mi_tierra_orders using(true);end if;end",/not what was there before the release: row policy public\.mi_tierra_orders\.own/],
  ['reaches',"begin if exists(select 1 from pg_event_trigger_ddl_commands() where command_tag='CREATE TABLE' and schema_name='public') then create table if not exists elsewhere.made(id integer);end if;end",/outside our tables: .*elsewhere\.made/]]){
  add(name,body);const id=print(name);assert.ok(id);if(name==='reaches')sql(DB,'grant create,usage on schema elsewhere to hoc_back_owner');refused(restore(copy),/has to be reviewed/);refused(restore(copy,saved,id),why);if(name==='reaches')sql(DB,'revoke create,usage on schema elsewhere from hoc_back_owner');off(name);same()}
});
await proof('permissions the owner has no right to set again stop the restore instead of being dropped',()=>{
 const whole=restore(copy);sql(DB,'revoke hoc_back_other from hoc_back_owner');refused(whole,/permission denied to set role|must be able to SET ROLE/);assert.ok(warned());sql(DB,'grant hoc_back_other to hoc_back_owner');
 sql(DB,'alter default privileges for role hoc_back_admin in schema mt_private grant select on tables to anon');refused(restore(snapshot(),state()),/permission denied to change default privileges/);assert.ok(warned());sql(DB,'alter default privileges for role hoc_back_admin in schema mt_private revoke select on tables from anon');same();
 sql('postgres',`drop database ${DB}`);
});
