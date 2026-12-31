// Disposable database only, called by run.sh. Rehearses the database release in RELEASE.md from what
// main has today: check, snapshot, apply, verify, use, roll back. Run as a database owner who is not a
// superuser, like the hosted database. Everyone here is invented.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {BUNDLE,DRIVER,FILES,OPERATOR,STAFF,back,here,listed,proof,read,rig} from './release-lib.mjs';
import {spawn,spawnSync} from 'node:child_process';
const argv=process.argv.slice(2),DB='hoc_release',{sql,owner,dump,permissions,state,as,preflight,verify,functions,answers,fresh}=rig(argv,DB),order=k=>`d1000000-0000-4000-8000-00000000000${k}`;
const act=(who,id,event,attempt=0)=>as(DB,who,'mt_delivery_action',{p_id:id,p_event:event,p_attempt:attempt,p_reason:null,p_confirm:true});
const deliver=k=>{as(DB,DRIVER,'mt_driver_offer',{p_id:order(k),p_attempt:1,p_accept:true});act(DRIVER,order(k),'picked_up',1);act(DRIVER,order(k),'handed_off',1)};
let today,allowed,saved,before,copy,alerts,held,online;
const changed=()=>{const now=functions();return Object.keys(held).filter(f=>held[f]!==now[f]).sort()};
const lockPhone=()=>{as(DB,DRIVER,'mt_driver_set_available',{p_available:true});sql(DB,`update mt_private.driver_presence set heartbeat_at=now()-interval '10 minutes' where driver_id='${DRIVER}'`)};

await proof('today\'s production files install for an ordinary database owner, and the check finds nothing wrong',()=>{
 fresh();
 for(const f of ['schema','catering','security-hardening','staff-allowlist','staff-deny','delivery','driver-operations','driver-pnl','driver-mobile','multi-merchant','network-availability','network-operations','universal-payments'])owner(DB,read(f+'.sql'));
 if(process.env.HOC_BASELINE){console.log(owner(DB,`select n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')|'||md5(regexp_replace(p.prosrc,'\\s','','g')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','mt_private') and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e') order by 1`));process.exit(0)}
 const seen=preflight();assert.deepEqual(seen.filter(r=>r.kind!=='review'&&r.n),[]);assert.deepEqual(seen.filter(r=>/function /.test(r.what)&&!/push functions/.test(r.what)),[]);
});
await proof('real history and hosted push alerts are in place before the release',()=>{
 today=sql(DB,`select (now() at time zone 'America/Indiana/Indianapolis')::date`);
 owner(DB,readFileSync(new URL('../fixtures/hosted-push-standin.sql',import.meta.url),'utf8')+`insert into mt_private.driver_push_device values('${DRIVER}','{}',now());insert into mt_private.hoc_network_operators values('${OPERATOR}');
insert into public.mi_tierra_orders(id,request_id,customer_name,customer_phone,pickup_time,order_items,subtotal_cents) select ('d1000000-0000-4000-8000-00000000000'||k)::uuid,gen_random_uuid(),'Sample Guest','+18125550133',now()+interval '1 hour','[{"id":"sample","name":"Sample","qty":1}]',1200 from generate_series(1,4) k;
insert into public.mi_tierra_deliveries(order_id,address,city,state,zip,distance_meters,driver_fee_cents,hoc_fee_cents) select ('d1000000-0000-4000-8000-00000000000'||k)::uuid,'1 Fictional Lane','Columbus','IN','47201',6035,750,100 from generate_series(1,4) k;`);
 as(DB,DRIVER,'mt_driver_set_available',{p_available:true});online=answers();as(DB,DRIVER,'mt_driver_set_available',{p_available:true});for(const k of [1,2,3,4])as(DB,STAFF,'hoc_payment_action',{p_id:order(k),p_action:'confirm',p_provider:'square',p_reference:'OLD-'+k,p_total_cents:2050,p_delivery_cents:850});
 for(const e of ['accepted','ready','assigned'])act(STAFF,order(1),e);deliver(1);act(STAFF,order(2),'accepted');
 as(DB,DRIVER,'mt_driver_set_minutes',{p_day:today,p_minutes:90});as(DB,OPERATOR,'hoc_network_add_cost',{p_id:order(9),p_merchant:null,p_day:today,p_category:'hosting',p_cents:500});
});
await proof('an order out with a driver stops the release, and nothing at all is changed',()=>{
 for(const e of ['accepted','ready','assigned'])act(STAFF,order(3),e);assert.equal(preflight().find(r=>r.kind==='stop'&&/out with a driver/.test(r.what)).n,1);
 const was=dump(DB);assert.throws(()=>owner(DB,BUNDLE),/Drain dispatch/);assert.equal(dump(DB),was);deliver(3);
});
await proof('a failure in the last file undoes every file before it',()=>{
 const seen=preflight();assert.ok(!seen.some(r=>r.kind!=='review'&&r.n));for(const f of ['mt_private.push_on_offer()','public.push_claim()'])assert.ok(seen.some(r=>r.kind==='review'&&r.what==='function is not in the repo: '+f),f);
 assert.deepEqual(seen.filter(r=>/differs/.test(r.what)).map(r=>[r.kind,r.what.match(/mt_driver_\w+/)[0]]),['heartbeat','presence','set_available'].map(f=>['review','mt_driver_'+f]));assert.ok(seen.some(r=>r.what==='trigger is not in the repo: push_on_offer on public.mi_tierra_deliveries'));assert.equal(seen.find(r=>/completed deliveries/.test(r.what)).n,2);
 held=functions();alerts=sql(DB,'select count(*) from mt_private.push_outbox');before=dump(DB);allowed=permissions();saved=state();copy=dump(DB,['--schema=public','--schema=mt_private']);assert.throws(()=>owner(DB,BUNDLE.replace(/commit;\n$/,'select 1/0;\ncommit;\n')),/division by zero/);assert.equal(dump(DB),before);
});
await proof('a changed function the release would overwrite stops it at the check',()=>{
 const was=sql(DB,`select pg_get_functiondef('mt_private.mt_driver_offer(uuid,integer,boolean)'::regprocedure)`);owner(DB,was.replace('begin','begin perform 1;'));
 assert.ok(preflight().some(r=>r.kind==='stop'&&/mt_driver_offer/.test(r.what)));owner(DB,was);assert.ok(!preflight().some(r=>r.kind==='stop'&&r.n));assert.equal(dump(DB),before);
});
await proof('a phone checking in at the same moment makes the release wait, give up and change nothing',async()=>{
 const line=[...argv.slice(1),'-d',DB,'-qAt'],p=spawn(argv[0],line),done=new Promise(ok=>p.on('close',ok));let ready;const locked=new Promise(ok=>ready=ok);p.stdout.on('data',ready);
 p.stdin.write(`begin;update mt_private.driver_presence set heartbeat_at=heartbeat_at;select 1;\n`);await locked;
 assert.throws(()=>owner(DB,BUNDLE.replace("lock_timeout='10s'","lock_timeout='300ms'")),/lock timeout/);p.stdin.end('rollback;\n');await done;assert.equal(dump(DB),before);
});
await proof('the release applies in one piece, every switch stays off and nothing is billed for the past',()=>{
 owner(DB,BUNDLE);const seen=verify(DB);assert.deepEqual(seen.filter(r=>r[0]==='must be zero'&&r[2]!=='0'),[]);assert.equal(seen.filter(r=>r[0]==='must be zero').length,12);
 const check=Object.fromEntries(seen.filter(r=>r[0]==='check').map(r=>[r[1],Number(r[2])]));assert.equal(check['completed deliveries on record'],2);assert.equal(check['network operators'],1);assert.equal(check['open orders not yet with a driver'],2);
 assert.ok(preflight().some(r=>r.kind==='stop'&&/already installed/.test(r.what)));assert.throws(()=>owner(DB,BUNDLE));assert.equal(verify(DB).length,seen.length);
});
await proof('every hosted push function, table, trigger and permission is untouched, and only the listed functions changed',()=>{
 if(process.env.HOC_REPLACED){console.log(changed().join('\n'));process.exit(0)}
 assert.deepEqual(changed(),listed());for(const f of Object.keys(held).filter(f=>/push_|heartbeat|driver_presence|set_available/.test(f)))assert.ok(!listed().includes(f),f);
 const part=t=>before.split('\n\n').filter(b=>b.includes(t));for(const t of ['TABLE mt_private.driver_push_device','TABLE mt_private.push_outbox','TRIGGER push_on_offer','FUNCTION public.push_claim','TABLE mt_private.driver_presence']){assert.ok(part(t).length,t);const after=dump(DB);for(const b of part(t))assert.ok(after.includes(b),b)}
 const open=t=>new Set(t.split('\n').filter(l=>/ (anon|-) [A-Z]+ [tf] from /.test(l)&&/^(relation|column|function|schema) /.test(l))),was=open(allowed);
 assert.deepEqual([...open(permissions())].filter(l=>!was.has(l)),[],'nothing new is open to visitors, even with broad default permissions');
 assert.equal(sql(DB,'select count(*) from mt_private.push_outbox'),alerts,'the release itself sends no alert');
});
await proof('availability answers are the same before and after, with the phone open, locked, unverified or expired',()=>{
 const n=()=>Number(sql(DB,`select count(*) from mt_private.hoc_driver_coverage_events where driver_id='${DRIVER}'`)),was=n();assert.deepEqual(answers(),online);assert.deepEqual(online.filter(Array.isArray).map(x=>x[1]),[true,true,true,false,false,false,false]);assert.deepEqual(online.filter(Array.isArray).map(x=>x[2]),online.filter(Array.isArray).map(x=>x[1]));
 assert.ok(n()>was);assert.equal(sql(DB,`select count(*) from mt_private.hoc_driver_coverage_events where driver_id='${DRIVER}' and kind='presence_snapshot'`),'1');
 const last=JSON.parse(sql(DB,`select to_jsonb(e) from mt_private.hoc_driver_coverage_events e where background_until is not null order by event_id desc limit 1`));assert.equal(last.driver_id,DRIVER);
});
await proof('a locked phone still gets one alert, can take the order, and the alert sender keeps working',()=>{
 const claim=()=>{const out=sql(DB,'set role service_role;select public.push_claim()');return out?JSON.parse(out):null};while(claim());
 lockPhone();for(const e of ['accepted','ready','assigned'])act(STAFF,order(4),e);const got=claim();assert.deepEqual([got.order_id,got.devices],[order(4),1]);assert.equal(claim(),null,'one alert for one offer');
 assert.equal(as(DB,DRIVER,'mt_driver_operations',{p_day:today}).available,true);as(DB,DRIVER,'mt_driver_offer',{p_id:order(4),p_attempt:1,p_accept:false});
 assert.deepEqual([sql(DB,`select status from public.mi_tierra_deliveries where order_id='${order(4)}'`),as(DB,STAFF,'mt_driver_presence')],['ready',false],'declining goes offline through the hosted function');
 lockPhone();act(STAFF,order(4),'assigned',Number(sql(DB,`select attempt from public.mi_tierra_deliveries where order_id='${order(4)}'`)));const a=Number(sql(DB,`select attempt from public.mi_tierra_deliveries where order_id='${order(4)}'`));assert.equal(claim().order_id,order(4));
 as(DB,DRIVER,'mt_driver_offer',{p_id:order(4),p_attempt:a,p_accept:true});act(DRIVER,order(4),'picked_up',a);act(DRIVER,order(4),'handed_off',a);assert.equal(claim(),null);
 // The sender has no signed in person. Its changes are still recorded, with nobody named.
 assert.equal(sql(DB,`set role service_role;select public.push_device_gone('${DRIVER}')`),'t');assert.equal(sql(DB,`select actor_id is null and background_until is null from mt_private.hoc_driver_coverage_events order by event_id desc limit 1`),'t');
 assert.throws(()=>{lockPhone();act(STAFF,order(2),'ready');act(STAFF,order(2),'assigned')},/offline/,'no verified phone, no offer');
});
await proof('file by file gives exactly the same database as the single bundle',()=>{
 sql('postgres',`create database hoc_release_steps owner hoc_release_owner`);sql('hoc_release_steps',before);for(const f of FILES)owner('hoc_release_steps',read(f+'.sql'));assert.equal(dump('hoc_release_steps',['--schema-only']),dump(DB,['--schema-only']));
});
await proof('work carries on: the open order is delivered, the shop owes it, and the payment is recorded with HOC Pay off',()=>{
 const acct=()=>as(DB,OPERATOR,'hoc_shop_account',{p_merchant:'mi-tierra'});assert.deepEqual([acct().owes_now_cents,acct().not_in_ledger],[850,2]);
 as(DB,DRIVER,'mt_driver_set_available',{p_available:true});act(STAFF,order(2),'assigned');deliver(2);assert.equal(acct().owes_now_cents,1700);
 assert.equal(as(DB,OPERATOR,'hoc_shop_payment_record',{p_id:order(8),p_merchant:'mi-tierra',p_cents:1700,p_reference:'Check 1',p_received:today}).owes_now_cents,0);assert.throws(()=>as(DB,OPERATOR,'hoc_pay_balances',{p_test:false}),/off/);
});
await proof('every call the pages on main make today still works on the new database, with the same arguments',()=>{
 const day={p_day:today},eve={p_day:sql(DB,`select date '${today}'-1`)},range={p_start:eve.p_day,p_end:today};
 for(const [who,name,args] of [[DRIVER,'mt_driver_heartbeat',{}],[DRIVER,'mt_driver_jobs',{}],[DRIVER,'mt_driver_operations',day],[DRIVER,'mt_driver_pnl',range],[DRIVER,'mt_driver_set_minutes',{...day,p_minutes:60}],
  [DRIVER,'mt_driver_add_expense',{p_id:order(4),...day,p_category:'fuel',p_cents:100}],[DRIVER,'mt_driver_log_mileage',{p_id:order(5),...day,p_start:10,p_end:20}],[DRIVER,'mt_driver_gps_log',{p_id:order(6),...eve,p_miles:12}],
  [STAFF,'mt_driver_presence',{}],[STAFF,'hoc_merchant_config',{p_merchant:'mi-tierra'}],[OPERATOR,'hoc_network_report',range],[OPERATOR,'hoc_network_add_cost',{p_id:order(7),p_merchant:null,...day,p_category:'hosting',p_cents:100}]])assert.doesNotThrow(()=>as(DB,who,name,args),name);
 // Work saved by an old page says neither real nor test. It is kept and shown apart, not guessed.
 const pnl=as(DB,DRIVER,'mt_driver_pnl',range);assert.deepEqual([...new Set(pnl.unclassified.entries.map(e=>e.kind))].sort(),['expense','gps','hours','odometer']);
});
await proof('the snapshot brings back the exact database, run by the ordinary owner',()=>{
 const file=join(mkdtempSync(join(tmpdir(),'hoc-back-')),'before.sql'),list=join(tmpdir(),'hoc-back-state-'+process.pid);writeFileSync(file,copy);writeFileSync(list,saved);
 assert.notEqual(back(here('schema.sql'),list).status,0,'any other file is refused');const r=back(file,list);assert.equal(r.status,0,r.stderr);owner(DB,r.stdout);assert.equal(dump(DB),before);assert.equal(permissions(),allowed);assert.equal(state(),saved);
 assert.equal(as(DB,OPERATOR,'hoc_network_report',{p_start:today,p_end:today}).merchants.length,5);
});
await proof('the rehearsal for the real hosted schema runs, and refuses a file with customer rows',()=>{
 const dir=mkdtempSync(join(tmpdir(),'hoc-hosted-')),file=join(dir,'schema.sql'),run=(...f)=>spawnSync(process.execPath,[fileURLToPath(new URL('release-hosted.mjs',import.meta.url)),...f,...argv],{encoding:'utf8',maxBuffer:1e8});
 writeFileSync(file,copy);assert.match(run(file).stderr,/holds rows/);writeFileSync(file,dump(DB,['--schema-only','--schema=public','--schema=mt_private']));
 // With an event trigger like the ones hosting platforms install.
 writeFileSync(file+'.also',"create function extensions.hoc_watch() returns event_trigger language plpgsql as $$begin notify hoc_reload;end$$;create event trigger hoc_watch on ddl_command_end execute function extensions.hoc_watch();");writeFileSync(file+'.state',saved);const r=run(file,'--also',file+'.also','--state',file+'.state');assert.match(r.stdout,/reviewed: hoc_watch=/);assert.equal(r.status,0,r.stdout+r.stderr);assert.equal(r.stdout.match(/^PASS hosted/gm).length,6);
 // Something a restore renumbers or words differently is found there, not on the day it is needed.
 writeFileSync(file+'.state',saved.replace(/^(row\tt\trow policy\t.*)\t[^\t\n]+$/m,'$1\tanother wording'));const w=run(file,'--also',file+'.also','--state',file+'.state');assert.notEqual(w.status,0);assert.match(w.stdout,/FAIL hosted: a restore brings back/);
});
