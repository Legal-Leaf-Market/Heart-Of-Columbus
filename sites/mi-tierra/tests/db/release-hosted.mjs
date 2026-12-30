// Rehearses the release on the real hosted structure, in a disposable database. Give a schema only dump
// first, then the psql command: node tests/db/release-hosted.mjs hosted-schema.sql psql -h ...
// Event triggers go in a second file: hosted-schema.sql --also hosted-extra.sql psql -h ...
// It refuses a file with rows in it. Keep the file off GitHub. It never contacts the hosted database.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BUNDLE,DRIVER,back,listed,rig} from './release-lib.mjs';
const [file,...rest]=process.argv.slice(2),also=rest[0]==='--also'?rest.splice(0,2)[1]:null,argv=rest,DB='hoc_release_hosted',{sql,owner,dump,permissions,state,preflight,verify,functions,answers,fresh}=rig(argv,DB);
const proof=(name,fn)=>{try{fn();console.log('PASS hosted: '+name)}catch(e){console.log('FAIL hosted: '+name);throw e}};
const text=readFileSync(file,'utf8');if(/^(COPY |INSERT INTO )/m.test(text)){console.error('This file holds rows. Use a schema only dump.');process.exit(2)}
let before,held,online,reviewed=[];
proof('the hosted structure loads',()=>{
 const roles=[...new Set([...text.matchAll(/^(?:ALTER .* OWNER TO|GRANT .* TO|REVOKE .* FROM|ALTER DEFAULT PRIVILEGES FOR ROLE) "?([a-z_]+)"?/gm)].map(m=>m[1]))].filter(r=>r!=='postgres'&&r!=='public');
 sql('postgres',`drop database if exists ${DB}`);fresh('create schema if not exists extensions;create extension if not exists pgcrypto;');
 for(const r of roles)sql(DB,`do $$ begin if not exists(select 1 from pg_roles where rolname='${r}') then create role ${r} nologin;end if;end $$;`);
 sql(DB,text.split('\n').filter(l=>!/^\\(un)?restrict |^CREATE SCHEMA public;$|^ALTER SCHEMA public OWNER TO |^COMMENT ON SCHEMA public |^(GRANT|REVOKE) .* ON SCHEMA public /.test(l)).join('\n').replace(/( OWNER TO|FOR ROLE) "?postgres"?/g,'$1 hoc_release_owner'));
 // Just enough people and settings to ask the availability functions.
 sql(DB,`insert into mt_private.driver_invited(email) values('jake@heartofcolumbus.shop') on conflict do nothing;insert into mt_private.staff_invited(email) values('mitierra@heartofcolumbus.shop') on conflict do nothing;
insert into mt_private.hoc_merchants(slug,name,pickup_address) values('mi-tierra','Mi Tierra','Synthetic pickup') on conflict do nothing;`);
 // Event triggers are not in a dump of two schemas. Whoever runs this can add them, with their functions.
 if(also)sql(DB,readFileSync(also,'utf8'));
});
proof('the check finds nothing that stops the release',()=>{const seen=preflight();for(const r of seen.filter(r=>r.n&&r.kind!=='review'))console.log(r.kind+': '+r.what);reviewed=seen.map(r=>r.what.match(/has to be reviewed: (\w+=[0-9a-f]{32}), /)?.[1]).filter(Boolean);for(const r of seen.filter(r=>/rollback will refuse/.test(r.what)))console.log(r.kind+': '+r.what);assert.ok(!seen.some(r=>r.kind==='stop'&&r.n));});
if(sql(DB,`select to_regclass('mt_private.driver_push_device')`)){
 // Fill whatever the hosted device table requires with harmless values.
 const cols=sql(DB,`select a.attname||'|'||format_type(a.atttypid,null) from pg_attribute a where a.attrelid='mt_private.driver_push_device'::regclass and a.attnum>0 and not a.attisdropped and a.attidentity='' and a.attgenerated='' and (a.attname in ('driver_id','verified_at') or (a.attnotnull and not a.atthasdef))`).split('\n').map(l=>l.split('|'));
 const value=([name,type])=>name==='driver_id'?`'${DRIVER}'`:/timestamp|date/.test(type)?'now()':/json/.test(type)?`'{}'`:type==='uuid'?'gen_random_uuid()':type==='boolean'?'true':/int|numeric/.test(type)?'1':`'https://push.example.test/pretend'`;
 try{sql(DB,`insert into mt_private.driver_push_device(${cols.map(c=>c[0])}) values(${cols.map(value)})`)}catch(e){console.error('NOT TESTED: the hosted device table needs a value this script cannot invent. '+e.message.split('\n')[0]);process.exit(3)}
}
online=answers();held=functions();before=dump(DB);const allowed=permissions(),saved=state(),copy=dump(DB,['--schema=public','--schema=mt_private']);
proof('the release applies, every switch stays off and only the listed functions change',()=>{
 owner(DB,BUNDLE);assert.deepEqual(verify().filter(r=>r[0]==='must be zero'&&r[2]!=='0'),[]);const now=functions();assert.deepEqual(Object.keys(held).filter(f=>held[f]!==now[f]&&!listed().includes(f)),[]);
});
proof('the hosted availability functions answer the same as before',()=>{assert.deepEqual(answers(),online);for(const a of online.filter(Array.isArray))assert.equal(a[1],a[2],'the driver page and the shop page disagree: '+a[0])});
proof('the snapshot brings back the exact database',()=>{const f=join(mkdtempSync(join(tmpdir(),'hoc-hosted-')),'before.sql');writeFileSync(f,copy);writeFileSync(f+'.state',saved);const r=back(f,f+'.state',...reviewed);assert.equal(r.status,0,r.stderr);owner(DB,r.stdout);assert.equal(dump(DB),before);assert.equal(permissions(),allowed);assert.equal(state(),saved)});
