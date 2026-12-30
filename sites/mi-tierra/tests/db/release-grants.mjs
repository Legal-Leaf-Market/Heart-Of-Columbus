// The rollback on a small synthetic database whose owner hands out broad default permissions. Everything here is
// made up. The owner signs in as an ordinary role. Disposable database only.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {back,lines,lit,proof,read,rig} from './release-lib.mjs';
const argv=process.argv.slice(2),DB='hoc_release_grants',{go,sql,owner,dump,permissions,PASSWORD}=rig(argv,DB,'hoc_back_owner'),dir=mkdtempSync(join(tmpdir(),'hoc-grants-'));
const fixture=lines(readFileSync(new URL('../fixtures/rollback-grants.sql',import.meta.url),'utf8')),snapshot=()=>go('pg_dump',DB,['--schema=public','--schema=mt_private'],undefined,'hoc_back_owner');
const make=text=>{const f=join(dir,'before.sql');writeFileSync(f,text);return back(f)},restore=text=>{const r=make(text);assert.equal(r.status,0,r.stderr);return r.stdout};
// What a release might do: new objects, a function made again with other permissions, and one replaced.
const RELEASE=`create table public.extra(id integer);create table mt_private.extra(id integer);drop function public.closed();create function public.closed() returns text language sql as 'select null::text';create or replace function public.opened() returns integer language sql as 'select 9';grant select on public.lines to anon;`;
// Only the lines of the check that are about the way back matter here.
const CHECK=read('release-preflight.sql');
let before,allowed,copy;
// The check before a release warns about whatever would make the way back refuse.
const warned=()=>/^review\|.*the rollback will refuse/m.test(owner(DB,CHECK));
const same=()=>{assert.equal(permissions(),allowed);assert.equal(dump(DB),before)};
const refused=(text,why)=>{const now=[dump(DB),permissions()];assert.throws(()=>owner(DB,text),why);assert.deepEqual([dump(DB),permissions()],now,'nothing changed')};
await proof('the synthetic owner is an ordinary role, with broad default permissions and objects closed by hand',()=>{
 sql('postgres',`drop database if exists ${DB}`);sql('postgres',`do $$ declare r text;begin foreach r in array array['anon','authenticated','service_role','hoc_back_owner','hoc_back_other','hoc_back_admin'] loop if not exists(select 1 from pg_roles where rolname=r) then execute format('create role %I',r);end if;end loop;end $$;alter role hoc_back_owner login password ${lit(PASSWORD)};`);
 sql('postgres',`create database ${DB} owner hoc_back_owner`);sql(DB,`create schema elsewhere;create table elsewhere.people(id integer);create extension pgcrypto schema public;grant create on schema public to hoc_back_admin;alter default privileges for role hoc_back_admin in schema public grant all on tables to anon;`);
 assert.equal(owner(DB,`select rolsuper or rolbypassrls or session_user<>current_user from pg_roles where rolname=current_user`),'f');owner(DB,fixture);
 // Someone else passes on a permission, so who gave it matters too.
 sql(DB,'grant hoc_back_other to hoc_back_owner;set role hoc_back_other;grant select on public.open_menu to service_role;');
 before=dump(DB);allowed=permissions();copy=snapshot();
 for(const l of ['relation mi_tierra_orders owner hoc_back_owner anon','relation ticket owner hoc_back_owner anon','function closed() owner hoc_back_owner anon'])assert.ok(!allowed.includes(l),l);
 assert.match(allowed,/relation open_menu owner hoc_back_owner service_role SELECT f from hoc_back_other/);assert.match(copy,/^SET SESSION AUTHORIZATION hoc_back_other;$/m);
});
await proof('the way back restores every permission, who gave it and every default, as the ordinary owner',()=>{
 owner(DB,RELEASE);assert.notEqual(permissions(),allowed);owner(DB,restore(copy));same();
 // Once more, straight after. A new object gets the same broad permissions as it did before.
 owner(DB,restore(copy));same();owner(DB,'create table public.later(id integer)');assert.match(permissions(),/relation later owner hoc_back_owner anon SELECT/);owner(DB,'drop table public.later');
});
await proof('without that step the same restore opens closed objects, and the comparison sees it',()=>{
 const whole=restore(copy),plain=whole.replace(/ for r in select \* from pg_temp\.hoc_back_defaults loop perform pg_temp\.hoc_back_default\(r\.ns,r\.kind,case[^\n]*\n if exists[^\n]*\n/,' null;\n');assert.notEqual(plain,whole);
 owner(DB,plain);const now=permissions();assert.notEqual(now,allowed);for(const l of ['relation mi_tierra_orders owner hoc_back_owner anon SELECT','relation ticket owner hoc_back_owner anon USAGE','function closed() owner hoc_back_owner anon EXECUTE','schema mt_private owner hoc_back_owner authenticated USAGE'])assert.ok(now.includes(l),l);
 owner(DB,whole);same();
});
await proof('rows and function bodies that look like schema commands come back unchanged',()=>{
 assert.equal(owner(DB,'select count(*) from public.lines'),'4');assert.match(owner(DB,'select public.closed()'),/CREATE FUNCTION public\.fake\(\)/);
});
await proof('a restore that fails part way, or a damaged snapshot, changes nothing',()=>{
 owner(DB,RELEASE);const whole=restore(copy),end='-- The snapshot ends here.';assert.equal(whole.split(end).length,2);
 refused(whole.replace(end,'select 1/0;\n'+end),/division by zero/);refused(whole.replace('\ncommit;','\nselect 1/0;\ncommit;'),/division by zero/);
 refused(whole.replace(end,"alter default privileges in schema public grant all on types to anon;\n"+end),/would alter something outside our tables: default permissions/);
 for(const bad of [copy.slice(0,copy.length/2),copy.replaceAll('\n','\r\n'),copy.replace(/^GRANT .*\n/gm,''),go('pg_dump',DB,['--schema-only','--schema=public','--schema=mt_private'])]){const r=make(bad);assert.notEqual(r.status,0);assert.equal(r.stdout,'')}
 owner(DB,whole);same();
});
await proof('anything outside our tables stops the restore before it is lost',()=>{
 const whole=restore(copy);
 for(const [put,take,why] of [
  ['create function public.hook() returns trigger language plpgsql as $$begin return new;end$$;create trigger hook before insert on elsewhere.people for each row execute function public.hook()','drop function public.hook() cascade',/trigger elsewhere\.people\.hook/],
  ['create view elsewhere.menu as select item from public.open_menu','drop view elsewhere.menu',/table or view elsewhere\.menu/],
  ['create publication hoc_live for table public.open_menu where (id>0)','drop publication hoc_live',/published table hoc_live public\.open_menu/]]){sql(DB,put);refused(whole,why);assert.ok(warned(),'the check says so first');sql(DB,take)}
 assert.ok(!warned());same();
});
await proof('permissions the owner has no right to set again stop the restore instead of being dropped',()=>{
 const whole=restore(copy);sql(DB,'revoke hoc_back_other from hoc_back_owner');refused(whole,/permission denied to set role|must be able to SET ROLE/);assert.ok(warned());sql(DB,'grant hoc_back_other to hoc_back_owner');
 sql(DB,'alter default privileges for role hoc_back_admin in schema mt_private grant select on tables to anon');refused(restore(snapshot()),/permission denied to change default privileges/);assert.ok(warned());sql(DB,'alter default privileges for role hoc_back_admin in schema mt_private revoke select on tables from anon');same();
 sql('postgres',`drop database ${DB}`);
});
