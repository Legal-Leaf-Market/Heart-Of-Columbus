// Disposable database only, called by run.sh just before test-money.sql is applied. Copies the
// database, fills the copies with real and test orders, upgrades one, and proves nothing is lost or
// mixed. The second copy proves that unclear records stop the upgrade. Everyone here is invented.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {handleMerchantDelivery} from '../../netlify/functions/merchant-delivery.mjs';
import {handleMerchantPaid} from '../../netlify/functions/merchant-paid.mjs';
import {reconcileDriverSource,summarizeNetwork} from '../../app/network-operations-core.mjs';
import {shopifySimulator} from '../fixtures/shopify-simulator.mjs';
const [cmd,...args]=process.argv.slice(2),FILE=new URL('../../supabase/test-money.sql',import.meta.url);
const run=(db,text)=>{const r=spawnSync(cmd,[...args,...(db?['-d',db]:[]),'-v','ON_ERROR_STOP=1','-qAt'],{input:text,encoding:'utf8',maxBuffer:1e8});if(r.status)throw new Error(r.stderr.trim());return r.stdout.trim()};
const lit=v=>v===null||v===undefined?'null':typeof v==='number'||typeof v==='boolean'?String(v):`'${(typeof v==='object'?JSON.stringify(v):String(v)).replaceAll("'","''")}'`;
const line=(role,who,name,a)=>`set request.jwt.claim.sub='${who||''}';set role ${role};select to_jsonb(public.${name}(${Object.entries(a).map(([k,v])=>`${k}=>${lit(v)}`).join(',')}));`;
const proof=async(name,fn)=>{try{await fn();console.log('PASS test money: '+name)}catch(e){console.log('FAIL test money: '+name);throw e}};
let n=0;const uuid=()=>`b1000000-0000-4000-8000-${String(++n).padStart(12,'0')}`;
const [mt,cookie,driver,operator]=Array.from({length:4},uuid),SHOP='cookie-paradise',secret='pretend-signing-secret-only',shop='cookie-test.myshopify.com',store=shopifySimulator({secret,shop});
const env={MT_SUPABASE_URL:'https://records.example.test',MT_SUPABASE_ANON_KEY:'anon',MT_SUPABASE_SERVICE_KEY:'service',MT_GOOGLE_ROUTES_KEY:'simulated',HOC_EXTERNAL_INTAKE_ENABLED:'true',MT_DELIVERY_PAYMENT_READY:'true',HOC_PAID_NOTICE_ENABLED:'true',HOC_PAID_NOTICE_SECRET:secret,HOC_PAID_NOTICE_SHOP:shop,HOC_PAID_NOTICE_MERCHANT:SHOP};
const TABLES={hoc_payment_receipts:'order_id',driver_earnings:'order_id',hoc_pay_journals:'id',hoc_pay_entries:'journal_id,account'};
function world(db){
 const sql=t=>run(db,t),json=t=>JSON.parse(sql(t)),as=(who,name,a={})=>{const out=sql(line('authenticated',who,name,a));return out?JSON.parse(out):null};
 const act=(who,id,event,attempt)=>as(who,'mt_delivery_action',{p_id:id,p_event:event,p_attempt:attempt,p_reason:null,p_confirm:true});
 const offer=(staff,id)=>{for(const e of ['accepted','ready','assigned'])act(staff,id,e,0)},finish=id=>{as(driver,'mt_driver_offer',{p_id:id,p_attempt:1,p_accept:true});act(driver,id,'picked_up',1);act(driver,id,'handed_off',1)};
 const net=async(url,o)=>{const u=new URL(url);if(u.host==='routes.googleapis.com')return Response.json({routes:[{distanceMeters:7644}]});if(u.pathname==='/auth/v1/user')return Response.json({id:cookie,email_confirmed_at:'2026-01-01'});
  const name=u.pathname.split('/').pop(),role=['hoc_external_request','hoc_merchant_notice'].includes(name)?'service_role':'authenticated';try{return Response.json(JSON.parse(sql(line(role,role==='service_role'?'':cookie,name,JSON.parse(o.body)))))}catch(e){net.last=e.message;return Response.json({},{status:400})}};
 const notice=async r=>(await handleMerchantPaid(r,{env:k=>env[k],fetchImpl:net})).json();
 // One request on the cookie tablet. Signed means paid with a pretend card; otherwise staff type in a receipt.
 const tablet=async signed=>{const ref='MONEY-'+(++n),extra=signed?{discountCents:0,taxCents:189,tipCents:500,confirmedTotalCents:4539}:{},r=await handleMerchantDelivery(new Request('https://hoc.example.test/api/merchant-delivery',{method:'POST',headers:{origin:'https://hoc.example.test','content-type':'application/json',authorization:'Bearer staff'},
   body:JSON.stringify({merchant:SHOP,action:'submit',deliveryAddress:'12 Fictional Street',deliveryCity:'Columbus',deliveryZip:'47201',externalRef:ref,requestId:uuid(),customerName:'Sample Guest',customerPhone:'+18125550188',pickupTime:new Date(Date.now()+36e5).toISOString(),subtotalCents:2700,confirmedDeliveryFeeCents:1150,...extra})}),{env:k=>env[k],fetchImpl:net});
  assert.equal(r.status,200,await r.text()+' '+(net.last||''));const id=sql(`select id from public.mi_tierra_orders where merchant_id='${SHOP}' and external_ref='${ref}'`);
  if(signed){const c=json(`select to_jsonb(k) from mt_private.hoc_checkouts k where order_id='${id}'`),o=store.order(c);await notice(store.paid(o));assert.equal((await notice(store.transaction(o))).result,'confirmed')}
  else as(cookie,'hoc_payment_action',{p_id:id,p_action:'confirm',p_provider:'other-pos',p_reference:ref,p_total_cents:4000,p_delivery_cents:1150});
  return id};
 // A restaurant order paid at the register, 766 cents of fees.
 const place=()=>{const r=uuid();return sql(`set role service_role;select public.mt_place_delivery(jsonb_build_object('request_id','${r}','customer_name','Sample Guest','customer_phone','+18125550188','subtotal_cents',3000,'pickup_time',now(),'order_items',jsonb_build_array(jsonb_build_object('id','test','name','Sample food','qty',1))),jsonb_build_object('address','12 Fictional Street','city','Columbus','state','IN','zip','47201','distance_meters',4000,'driver_fee_cents',666,'hoc_fee_cents',100));reset role;select id from public.mi_tierra_orders where request_id='${r}'`).split('\n').at(-1)};
 const register=()=>{const id=place();as(mt,'hoc_payment_action',{p_id:id,p_action:'confirm',p_provider:'square',p_reference:'REG-'+(++n),p_total_cents:3976,p_delivery_cents:766});return id};
 const snap=()=>Object.fromEntries(Object.entries(TABLES).map(([t,by])=>[t,json(`select coalesce(jsonb_agg(to_jsonb(x)-'test' order by ${by}),'[]') from mt_private.${t} x`)]));
 const settle=(m,cents,ref,test)=>as(operator,'hoc_pay_settle',{p_merchant:m,p_cents:cents,p_reference:ref,...(test===undefined?{}:{p_test:test})}),due=(m,test)=>as(operator,'hoc_pay_balances',test===undefined?{}:{p_test:test})[m]?.merchant_receivable??0;
 const cls=(t,where)=>sql(`select string_agg(distinct test::text,',') from mt_private.${t} where ${where}`);
 return {sql,json,as,act,offer,finish,tablet,register,place,snap,settle,due,cls};
}
const A='hoc_money_a',B='hoc_money_b',a=world(A),b=world(B),MIG=readFileSync(FILE,'utf8'),day=run('',`select (now() at time zone 'America/Indiana/Indianapolis')::date`),monday=run('',`select date_trunc('week',now() at time zone 'America/Indiana/Indianapolis')::date`);
run('',`create database ${A} template ${run('','select current_database()')}`);
const old={};
await proof('a database with real and test orders, made before the upgrade',async()=>{
 // Test card payments, through the whole pretend processor flow.
 const flow=spawnSync(process.execPath,[new URL('./hoc-pay-flow.mjs',import.meta.url).pathname,cmd,...args,'-d',A],{encoding:'utf8',maxBuffer:1e8});assert.equal(flow.status,0,flow.stdout+flow.stderr);
 a.sql(`update mt_private.hoc_pay_gate set sandbox_enabled=true;update mt_private.driver_presence set available=false;insert into auth.users values('${mt}','money-mt@example.test',now()),('${cookie}','money-cookie@example.test',now()),('${driver}','money-driver@example.test',now()),('${operator}','money-operator@example.test',now());
 insert into mt_private.driver_invited(email) values('money-driver@example.test');insert into mt_private.hoc_network_operators values('${operator}');insert into public.mi_tierra_staff(user_id,name) values('${mt}','Sample Staff');insert into mt_private.hoc_merchant_staff values('${SHOP}','${cookie}');
 update mt_private.hoc_merchants set intake_enabled=true,pickup_address='Synthetic pickup',price_version='v2' where slug='${SHOP}';update mt_private.hoc_merchants set payment_proof='signed' where slug='${SHOP}';`);
 a.as(driver,'mt_driver_set_available',{p_available:true});
 old.real=[a.register(),a.register()];for(const id of old.real){a.offer(mt,id);a.finish(id)}
 old.test=[await a.tablet(true)];a.offer(cookie,old.test[0]);a.finish(old.test[0]);
 old.moving=await a.tablet(true);a.offer(cookie,old.moving);
 old.legacy=uuid();a.sql(`insert into mt_private.driver_earnings(order_id,driver_id,day,delivered_at,driver_cents,hoc_cents,merchant_id) values('${old.legacy}','${driver}','${day}',now(),666,100,'mi-tierra')`);
 assert.equal(a.settle('mi-tierra',766,'OLD-REAL').due_cents,766);assert.equal(a.settle(SHOP,1000,'OLD-TEST').due_cents,650);
 // Before the upgrade everything was one pile. This is the problem being fixed.
 assert.equal(a.as(driver,'mt_driver_pnl',{p_start:day,p_end:day}).earnings.orders,4);
});
run('',`create database ${B} template ${A}`);
await proof('the upgrade keeps every record, and marks each one from its own proof',()=>{
 const before=a.snap();a.sql(MIG);assert.deepEqual(a.snap(),before);for(const t of Object.keys(TABLES))assert.ok(before[t].length>3,t);
 for(const id of [...old.real,old.legacy])assert.equal(a.cls('driver_earnings',`order_id='${id}'`),'false');for(const id of old.real)assert.deepEqual([a.cls('hoc_payment_receipts',`order_id='${id}'`),a.cls('hoc_pay_journals',`order_id='${id}'`)],['false','false']);
 for(const id of old.test)for(const t of ['driver_earnings','hoc_payment_receipts','hoc_pay_journals'])assert.equal(a.cls(t,`order_id='${id}'`),'true');
 assert.equal(a.cls('hoc_payment_receipts',"provider='stripe' and order_id in (select order_id from mt_private.hoc_pay_attempts where charge_ref is not null)"),'true');assert.equal(a.cls('hoc_pay_journals',"kind in ('fee_collected','fee_refund')"),'true');
 assert.deepEqual([a.cls('hoc_pay_journals',"source_key='settle:mi-tierra:OLD-REAL'"),a.cls('hoc_pay_journals',"source_key='settle:cookie-paradise:OLD-TEST'")],['false','true']);
});
await proof('a journal with no proof of its side stops the upgrade and changes nothing',()=>{
 const id=uuid();b.sql(`select mt_private.hoc_pay_post('delivered:${id}','mi-tierra','${id}','delivered_weekly','{"merchant_receivable":766,"driver_payable":-666,"hoc_fee_revenue":-100}')`);const before=b.snap();
 assert.throws(()=>b.sql(MIG),new RegExp('No proof says.*'+id));assert.deepEqual(b.snap(),before);
});
await proof('unclear settlements stop the upgrade and change nothing',async()=>{
 b.sql(`update mt_private.hoc_merchants set payment_proof='staff' where slug='${SHOP}'`);const id=await b.tablet(false);b.offer(cookie,id);b.finish(id);const before=b.snap();
 assert.throws(()=>b.sql(MIG),/cover both test and real/);assert.deepEqual(b.snap(),before);assert.equal(b.sql("select count(*) from information_schema.columns where table_schema='mt_private' and table_name='hoc_pay_journals' and column_name='test'"),'0');assert.throws(()=>b.sql('update mt_private.hoc_pay_journals set kind=kind'),/permanent|never|append/i);
});
await proof('nobody can choose, forge or change the side',()=>{
 assert.throws(()=>a.sql('update mt_private.hoc_pay_journals set test=not test'),/permanent|never|append/i);for(const t of ['hoc_payment_receipts','driver_earnings'])assert.throws(()=>a.sql(`update mt_private.${t} set test=not test`),/never reclassified/);
 const id=a.place(),receipt=t=>`insert into mt_private.hoc_payment_receipts(merchant_id,provider,reference_hash,order_id,test) values('mi-tierra','square','forged','${id}',${t})`;assert.throws(()=>a.sql(receipt(true)),/must be clear/);
 assert.throws(()=>a.sql(`insert into mt_private.driver_earnings(order_id,driver_id,day,delivered_at,driver_cents,hoc_cents,merchant_id) values('${id}','${driver}','${day}',now(),666,100,'mi-tierra')`),/need a payment receipt/);
 for(const [kind,order,t] of [['delivered_weekly',old.test[0],false],['delivered_weekly',old.real[0],true],['weekly_settlement',null,null],['fee_collected',old.real[0],null]])assert.throws(()=>a.sql(`select mt_private.hoc_pay_post('fee:${uuid()}','mi-tierra',${lit(order)},'${kind}','{"settlement_cash":1,"merchant_receivable":-1}',${lit(t)})`),/must be clear/,kind);
 assert.equal(a.sql(`select bool_or(has_function_privilege(r,f,'execute')) from unnest(array['anon','authenticated','service_role']) r,unnest(array['mt_private.hoc_pay_post(text,text,uuid,text,jsonb,boolean)','mt_private.hoc_order_took_test(uuid)','mt_private.hoc_money_class()']) f`),'f');
 assert.equal(a.sql(`select bool_or(has_function_privilege(r,f,'execute')) from unnest(array['anon','service_role']) r,unnest(array['public.hoc_pay_settle(text,integer,text,boolean)','public.hoc_pay_balances(boolean)']) f`),'f');
});
await proof('staff cannot call an order really paid after it took a test payment',()=>{
 const id=a.sql(`select d.order_id from public.mi_tierra_deliveries d join mt_private.hoc_pay_attempts p on p.order_id=d.order_id where p.charge_ref is not null and p.hold='refund_due' and d.payment_status in ('awaiting','link_sent') and d.status in ('new','accepted','ready') limit 1`);assert.ok(id,'the flow leaves one');
 const [subtotal,fee]=a.sql(`select o.subtotal_cents||','||(d.driver_fee_cents+d.hoc_fee_cents) from public.mi_tierra_orders o join public.mi_tierra_deliveries d on d.order_id=o.id where o.id='${id}'`).split(',').map(Number);
 assert.throws(()=>a.as(mt,'hoc_payment_action',{p_id:id,p_action:'confirm',p_provider:'square',p_reference:'REAL-1',p_total_cents:subtotal+fee,p_delivery_cents:fee}),/took a test payment/);
});
await proof('new orders: the driver sees which is a test, and only real deliveries are pay',async()=>{
 const pnl=()=>a.as(driver,'mt_driver_pnl',{p_start:day,p_end:day}),was=pnl();assert.deepEqual([was.earnings.orders,was.earnings.driver_cents,was.earnings.tip_cents,was.test_earnings.orders,was.test_earnings.driver_cents,was.test_earnings.tip_cents],[3,1998,0,1,1050,500]);
 const real=a.register();a.offer(mt,real);const seen=Object.fromEntries(a.as(driver,'mt_driver_jobs').map(j=>[j.id,j.delivery.test]));assert.deepEqual([seen[real],seen[old.moving]],[false,true]);a.finish(old.moving);a.finish(real);
 const now=pnl();assert.deepEqual([now.earnings.orders,now.earnings.driver_cents,now.test_earnings.orders,now.test_earnings.driver_cents,now.test_earnings.tip_cents],[4,2664,2,2100,1000]);assert.deepEqual(now.merchants.map(m=>[m.merchant_id,Number(m.driver_cents)]),[['mi-tierra',2664]]);
 const ops=a.as(driver,'mt_driver_operations',{p_day:day});assert.deepEqual([ops.earnings,ops.test_earnings],[now.earnings,now.test_earnings]);old.real.push(real);old.test.push(old.moving);
});
await proof('books export, operator report and scorecard count real orders only',()=>{
 const p={p_start:day,p_end:day},source=a.as(operator,'hoc_driver_earnings_source',p),report=a.as(operator,'hoc_network_report',p),ids=source.sources.map(s=>s.sourceId),tests=Number(a.sql('select count(*) from mt_private.driver_earnings where test'));
 for(const id of old.real)assert.ok(ids.includes(id));for(const id of old.test)assert.ok(!ids.includes(id));assert.equal(source.testDeliveriesExcluded,tests);assert.ok(tests>=2);reconcileDriverSource(report,source);
 assert.equal(summarizeNetwork(report).totals.hoc_cents,100*ids.length);const c=report.merchants.find(m=>m.merchant_id===SHOP);assert.deepEqual([c.orders,c.hoc_cents,c.driver_cents,c.test_orders],[0,0,0,2]);
 const week=t=>a.as(operator,'hoc_weekly_scorecard',{p_monday:monday,p_sandbox:t}),count=t=>Number(a.sql(`select count(*) from mt_private.hoc_payment_receipts where test=${t}`));assert.equal(week(false).paid_orders+week(true).paid_orders,count(false)+count(true));assert.equal(week(false).paid_orders,3);
 const before=Number(run('','select coalesce(sum(driver_cents),0) from mt_private.driver_earnings'));assert.equal(before,500,'one real delivery from legacy.sql');assert.equal(week(false).driver_fee_earned_cents,2664+before);assert.equal(week(false).hoc_refunds_cents,0);assert.ok(week(true).hoc_refunds_cents>0);
});
await proof('each side settles only its own balance, even for one shop with the same reference',async()=>{
 assert.deepEqual([a.due('mi-tierra'),a.due('mi-tierra',true),a.due(SHOP),a.due(SHOP,true)],[1532,0,0,2300]);
 assert.equal(a.settle('mi-tierra',766,'OLD-REAL').due_cents,1532,'the old entry again changes nothing');assert.equal(a.settle(SHOP,1000,'OLD-TEST',true).due_cents,2300,'and so does the old test entry');
 assert.throws(()=>a.settle(SHOP,1,'NEW-1'),/more than/,'test money never covers a real settlement');assert.throws(()=>a.settle('mi-tierra',1,'NEW-1',true),/more than/);assert.throws(()=>a.settle(SHOP,1,'NEW-1',null),/Invalid/);
 a.sql(`update mt_private.hoc_merchants set payment_proof='staff' where slug='${SHOP}'`);const id=await a.tablet(false);a.offer(cookie,id);a.finish(id);assert.deepEqual([a.due(SHOP),a.due(SHOP,true)],[1150,2300]);
 assert.throws(()=>a.settle(SHOP,1150,'OLD-TEST'),/already used/,'an old test reference cannot quietly swallow a real settlement');
 assert.deepEqual(a.settle(SHOP,1150,'WEEK-1'),{merchant:SHOP,due_cents:0,test:false});assert.equal(a.due(SHOP,true),2300);assert.equal(a.settle(SHOP,2300,'WEEK-1',true).due_cents,0);assert.equal(a.settle(SHOP,1150,'WEEK-1').due_cents,0);assert.throws(()=>a.settle(SHOP,1,'WEEK-2'),/more than/);
 for(const who of [mt,cookie,driver]){assert.throws(()=>a.as(who,'hoc_pay_settle',{p_merchant:SHOP,p_cents:1,p_reference:'X',p_test:false}),/unavailable/);assert.throws(()=>a.as(who,'hoc_pay_balances',{p_test:false}),/unavailable/)}
});
await proof('gates are unchanged: with HOC Pay off, real settlement stays shut and live payment proof stays locked',()=>{
 a.sql('update mt_private.hoc_pay_gate set sandbox_enabled=false');assert.throws(()=>a.settle('mi-tierra',1,'OFF-1'),/off/);assert.throws(()=>a.settle(SHOP,1,'OFF-1'),/off/);assert.equal(a.due(SHOP,true),0);assert.throws(()=>a.sql('update mt_private.hoc_paid_gate set live_enabled=true'),/check constraint/);
});
await proof('every ledger entry balances on its own side, and no order has pay on two sides',()=>{
 assert.equal(a.sql('select count(*) from (select j.id from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id group by j.id having sum(e.cents)<>0) x'),'0');
 assert.equal(a.sql('select count(*) from mt_private.driver_earnings e join mt_private.hoc_payment_receipts r using(order_id) where r.test<>e.test'),'0');assert.equal(a.sql("select count(*) from mt_private.driver_earnings e join mt_private.hoc_pay_journals j using(order_id) where j.kind like 'delivered%' and j.test<>e.test"),'0');
});
