// Disposable database only, called by run.sh. Rehearses the database release in RELEASE.md from what
// main has today: check, snapshot, apply, verify, use, roll back. Run as a database owner who is not a
// superuser, like the hosted database. Everyone here is invented.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const argv=process.argv.slice(2),at=argv.lastIndexOf('psql'),here=f=>new URL('../../supabase/'+f,import.meta.url),read=f=>readFileSync(here(f),'utf8');assert.ok(at>=0);
const go=(tool,db,flags,input)=>{const line=argv.with(at,tool),r=spawnSync(line[0],[...line.slice(1),'-d',db,...flags],{input,encoding:'utf8',maxBuffer:1e8});if(r.status!==0)throw new Error((r.stderr||String(r.error)).trim());return r.stdout};
const sql=(db,text)=>go('psql',db,['-v','ON_ERROR_STOP=1','-qAt'],text).trim(),OWNER='set role hoc_release_owner;\n',owner=(db,text)=>sql(db,OWNER+text);
const dump=(db,flags=[])=>go('pg_dump',db,flags).split('\n').filter(l=>!/^\\(un)?restrict /.test(l)).join('\n');
const lit=v=>v===null?'null':typeof v==='number'||typeof v==='boolean'?String(v):`'${String(v).replaceAll("'","''")}'`;
const as=(db,who,name,a={})=>{const out=sql(db,`set request.jwt.claim.sub='${who}';set role authenticated;select to_jsonb(public.${name}(${Object.entries(a).map(([k,v])=>`${k}=>${lit(v)}`).join(',')}));`);return out?JSON.parse(out):null};
const proof=(name,fn)=>{try{fn();console.log('PASS release: '+name)}catch(e){console.log('FAIL release: '+name);throw e}};
const DB='hoc_release',STAFF='00000000-0000-4000-8000-000000000001',DRIVER='00000000-0000-4000-8000-000000000004',OPERATOR='00000000-0000-4000-8000-000000000003',order=k=>`d1000000-0000-4000-8000-00000000000${k}`;
const FILES=read('release-order.txt').trim().split('\n'),BUNDLE=(()=>{const r=spawnSync('bash',[here('release-bundle.sh').pathname],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout})();
const preflight=()=>owner(DB,read('release-preflight.sql')).split('\n').filter(Boolean).map(l=>{const p=l.split('|');return {kind:p[0],what:p.slice(1,-1).join('|'),n:Number(p.at(-1))}});
const verify=db=>owner(db,read('release-verify.sql')).split('\n').filter(Boolean).map(l=>l.split('|'));
const act=(who,id,event,attempt=0)=>as(DB,who,'mt_delivery_action',{p_id:id,p_event:event,p_attempt:attempt,p_reason:null,p_confirm:true});
const deliver=k=>{as(DB,DRIVER,'mt_driver_offer',{p_id:order(k),p_attempt:1,p_accept:true});act(DRIVER,order(k),'picked_up',1);act(DRIVER,order(k),'handed_off',1)};
let today,before,copy;

proof('today\'s production files install for an ordinary database owner, and the check finds nothing wrong',()=>{
 sql('postgres',`do $$ begin if not exists(select 1 from pg_roles where rolname='hoc_release_owner') then create role hoc_release_owner nologin bypassrls;end if;end $$;`);sql('postgres',`create database ${DB} owner hoc_release_owner`);
 sql(DB,readFileSync(new URL('bootstrap.sql',import.meta.url),'utf8').split('\n').filter(l=>!/^(create role|\\)/.test(l)).join('\n')+`
grant usage on schema auth to hoc_release_owner;grant select,references on auth.users to hoc_release_owner;grant execute on function auth.uid() to hoc_release_owner;alter schema public owner to hoc_release_owner;drop schema test cascade;
alter default privileges for role hoc_release_owner in schema public grant all on tables to service_role;alter default privileges for role hoc_release_owner in schema public grant usage,select on sequences to service_role;`);
 for(const f of ['schema','catering','security-hardening','staff-allowlist','staff-deny','delivery','driver-operations','driver-pnl','driver-mobile','multi-merchant','network-availability','network-operations','universal-payments'])owner(DB,read(f+'.sql'));
 if(process.env.HOC_BASELINE){console.log(owner(DB,`select n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')|'||md5(regexp_replace(p.prosrc,'\\s','','g')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','mt_private') and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e') order by 1`));process.exit(0)}
 const seen=preflight();assert.deepEqual(seen.filter(r=>r.kind!=='review'&&r.n),[]);assert.deepEqual(seen.filter(r=>/function /.test(r.what)&&!/push functions/.test(r.what)),[]);
});
proof('real history and an unlisted push function are on record before the release',()=>{
 today=sql(DB,`select (now() at time zone 'America/Indiana/Indianapolis')::date`);
 owner(DB,`create table mt_private.driver_push_device(driver_id uuid primary key,subscription jsonb,verified_at timestamptz);alter table mt_private.driver_push_device enable row level security;alter table mt_private.driver_presence add column if not exists background_until timestamptz;
create function mt_private.push_not_in_repo() returns integer language sql as 'select 1';revoke all on function mt_private.push_not_in_repo() from public;insert into mt_private.hoc_network_operators values('${OPERATOR}');
insert into public.mi_tierra_orders(id,request_id,customer_name,customer_phone,pickup_time,order_items,subtotal_cents) select ('d1000000-0000-4000-8000-00000000000'||k)::uuid,gen_random_uuid(),'Sample Guest','+18125550133',now()+interval '1 hour','[{"id":"sample","name":"Sample","qty":1}]',1200 from generate_series(1,3) k;
insert into public.mi_tierra_deliveries(order_id,address,city,state,zip,distance_meters,driver_fee_cents,hoc_fee_cents) select ('d1000000-0000-4000-8000-00000000000'||k)::uuid,'1 Fictional Lane','Columbus','IN','47201',6035,750,100 from generate_series(1,3) k;`);
 as(DB,DRIVER,'mt_driver_set_available',{p_available:true});for(const k of [1,2,3])as(DB,STAFF,'hoc_payment_action',{p_id:order(k),p_action:'confirm',p_provider:'square',p_reference:'OLD-'+k,p_total_cents:2050,p_delivery_cents:850});
 for(const e of ['accepted','ready','assigned'])act(STAFF,order(1),e);deliver(1);act(STAFF,order(2),'accepted');
 as(DB,DRIVER,'mt_driver_set_minutes',{p_day:today,p_minutes:90});as(DB,OPERATOR,'hoc_network_add_cost',{p_id:order(9),p_merchant:null,p_day:today,p_category:'hosting',p_cents:500});
});
proof('an order out with a driver stops the release, and nothing at all is changed',()=>{
 for(const e of ['accepted','ready','assigned'])act(STAFF,order(3),e);assert.equal(preflight().find(r=>r.kind==='stop'&&/out with a driver/.test(r.what)).n,1);
 const was=dump(DB);assert.throws(()=>owner(DB,BUNDLE),/Drain dispatch/);assert.equal(dump(DB),was);deliver(3);
});
proof('a failure in the last file undoes every file before it',()=>{
 const seen=preflight();assert.ok(!seen.some(r=>r.kind!=='review'&&r.n));assert.ok(seen.some(r=>r.what.endsWith('mt_private.push_not_in_repo()')));assert.equal(seen.find(r=>/completed deliveries/.test(r.what)).n,2);
 before=dump(DB);copy=dump(DB,['--schema=public','--schema=mt_private']);assert.throws(()=>owner(DB,BUNDLE.replace(/commit;\n$/,'select 1/0;\ncommit;\n')),/division by zero/);assert.equal(dump(DB),before);
});
proof('the release applies in one piece, every switch stays off and nothing is billed for the past',()=>{
 owner(DB,BUNDLE);const seen=verify(DB);assert.deepEqual(seen.filter(r=>r[0]==='must be zero'&&r[2]!=='0'),[]);assert.equal(seen.filter(r=>r[0]==='must be zero').length,12);
 const check=Object.fromEntries(seen.filter(r=>r[0]==='check').map(r=>[r[1],Number(r[2])]));assert.equal(check['completed deliveries on record'],2);assert.equal(check['network operators'],1);assert.equal(check['open orders not yet with a driver'],1);
 assert.equal(sql(DB,'select mt_private.push_not_in_repo()'),'1');assert.ok(preflight().some(r=>r.kind==='stop'&&/already installed/.test(r.what)));assert.throws(()=>owner(DB,BUNDLE));assert.equal(verify(DB).length,seen.length);
});
proof('file by file gives exactly the same database as the single bundle',()=>{
 sql('postgres',`create database hoc_release_steps owner hoc_release_owner`);sql('hoc_release_steps',before);for(const f of FILES)owner('hoc_release_steps',read(f+'.sql'));assert.equal(dump('hoc_release_steps',['--schema-only']),dump(DB,['--schema-only']));
});
proof('work carries on: the open order is delivered, the shop owes it, and the payment is recorded with HOC Pay off',()=>{
 const acct=()=>as(DB,OPERATOR,'hoc_shop_account',{p_merchant:'mi-tierra'});assert.deepEqual([acct().owes_now_cents,acct().not_in_ledger],[0,2]);
 as(DB,DRIVER,'mt_driver_set_available',{p_available:true});for(const e of ['ready','assigned'])act(STAFF,order(2),e);deliver(2);assert.equal(acct().owes_now_cents,850);
 assert.equal(as(DB,OPERATOR,'hoc_shop_payment_record',{p_id:order(8),p_merchant:'mi-tierra',p_cents:850,p_reference:'Check 1',p_received:today}).owes_now_cents,0);assert.throws(()=>as(DB,OPERATOR,'hoc_pay_balances',{p_test:false}),/off/);
});
proof('every call the pages on main make today still works on the new database, with the same arguments',()=>{
 const day={p_day:today},eve={p_day:sql(DB,`select date '${today}'-1`)},range={p_start:eve.p_day,p_end:today};
 for(const [who,name,args] of [[DRIVER,'mt_driver_heartbeat',{}],[DRIVER,'mt_driver_jobs',{}],[DRIVER,'mt_driver_operations',day],[DRIVER,'mt_driver_pnl',range],[DRIVER,'mt_driver_set_minutes',{...day,p_minutes:60}],
  [DRIVER,'mt_driver_add_expense',{p_id:order(4),...day,p_category:'fuel',p_cents:100}],[DRIVER,'mt_driver_log_mileage',{p_id:order(5),...day,p_start:10,p_end:20}],[DRIVER,'mt_driver_gps_log',{p_id:order(6),...eve,p_miles:12}],
  [STAFF,'mt_driver_presence',{}],[STAFF,'hoc_merchant_config',{p_merchant:'mi-tierra'}],[OPERATOR,'hoc_network_report',range],[OPERATOR,'hoc_network_add_cost',{p_id:order(7),p_merchant:null,...day,p_category:'hosting',p_cents:100}]])assert.doesNotThrow(()=>as(DB,who,name,args),name);
 // Work saved by an old page says neither real nor test. It is kept and shown apart, not guessed.
 const pnl=as(DB,DRIVER,'mt_driver_pnl',range);assert.deepEqual([...new Set(pnl.unclassified.entries.map(e=>e.kind))].sort(),['expense','gps','hours','odometer']);
});
proof('the snapshot brings back the exact database from before',()=>{
 const file=join(mkdtempSync(join(tmpdir(),'hoc-back-')),'before.sql'),back=f=>spawnSync('bash',[here('release-rollback.sh').pathname,f],{encoding:'utf8',maxBuffer:1e8});writeFileSync(file,copy);
 assert.notEqual(back(here('schema.sql').pathname).status,0,'any other file is refused');const r=back(file);assert.equal(r.status,0,r.stderr);sql(DB,r.stdout);assert.equal(dump(DB),before);
 assert.equal(as(DB,OPERATOR,'hoc_network_report',{p_start:today,p_end:today}).merchants.length,5);
});
