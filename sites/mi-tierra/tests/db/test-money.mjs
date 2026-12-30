// Disposable database only, called by run.sh just before test-money.sql is applied. Copies the
// database, fills the copies with real and test orders, upgrades one, and proves nothing is lost or
// mixed. The second copy proves that unclear records stop the upgrade. Everyone here is invented.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {handleMerchantDelivery} from '../../netlify/functions/merchant-delivery.mjs';
import {handleMerchantPaid} from '../../netlify/functions/merchant-paid.mjs';
import {reconcileDriverSource,summarizeNetwork} from '../../app/network-operations-core.mjs';
import {handlePay} from '../../netlify/functions/hoc-pay.mjs';
import {makePayFlow} from '../../netlify/lib/hoc-pay-flow.mjs';
import {makeStripeSandbox} from '../../netlify/lib/hoc-pay.mjs';
import {scorecard} from '../../app/weekly-scorecard.mjs';
import {driverPnl} from '../../app/driver-ops-core.mjs';
import {stripeSimulator} from '../fixtures/stripe-simulator.mjs';
import {shopifySimulator} from '../fixtures/shopify-simulator.mjs';
const [cmd,...args]=process.argv.slice(2),FILE=new URL('../../supabase/test-money.sql',import.meta.url);
const run=(db,text)=>{const r=spawnSync(cmd,[...args,...(db?['-d',db]:[]),'-v','ON_ERROR_STOP=1','-qAt'],{input:text,encoding:'utf8',maxBuffer:1e8});if(r.status)throw new Error(r.stderr.trim());return r.stdout.trim()};
const lit=v=>v===null||v===undefined?'null':typeof v==='number'||typeof v==='boolean'?String(v):`'${(typeof v==='object'?JSON.stringify(v):String(v)).replaceAll("'","''")}'`;
const line=(role,who,name,a)=>`set request.jwt.claim.sub='${who||''}';set role ${role};select to_jsonb(public.${name}(${Object.entries(a).map(([k,v])=>`${k}=>${lit(v)}`).join(',')}));`;
const proof=async(name,fn)=>{try{await fn();console.log('PASS test money: '+name)}catch(e){console.log('FAIL test money: '+name);throw e}};
let n=0;const uuid=()=>`b1000000-0000-4000-8000-${String(++n).padStart(12,'0')}`;
const [mt,cookie,driver,operator]=Array.from({length:4},uuid),SHOP='cookie-paradise',secret='pretend-signing-secret-only',shop='cookie-test.myshopify.com',store=shopifySimulator({secret,shop});
const env={MT_SUPABASE_URL:'https://records.example.test',MT_SUPABASE_ANON_KEY:'anon',MT_SUPABASE_SERVICE_KEY:'service',MT_GOOGLE_ROUTES_KEY:'simulated',HOC_EXTERNAL_INTAKE_ENABLED:'true',MT_DELIVERY_PAYMENT_READY:'true',HOC_PAID_NOTICE_ENABLED:'true',HOC_PAID_NOTICE_SECRET:secret,HOC_PAID_NOTICE_SHOP:shop,HOC_PAID_NOTICE_MERCHANT:SHOP};
const TABLES={hoc_payment_receipts:'order_id',driver_earnings:'order_id',hoc_pay_journals:'id',hoc_pay_entries:'journal_id,account',driver_mileage:'id',driver_gps_runs:'id',driver_expenses:'id',driver_hours:'driver_id,day',hoc_network_costs:'id'};
function world(db){
 const sql=t=>run(db,t),json=t=>JSON.parse(sql(t)),as=(who,name,a={})=>{const out=sql(line('authenticated',who,name,a));return out?JSON.parse(out):null};
 const act=(who,id,event,attempt)=>as(who,'mt_delivery_action',{p_id:id,p_event:event,p_attempt:attempt,p_reason:null,p_confirm:true});
 const offer=(staff,id)=>{for(const e of ['accepted','ready','assigned'])act(staff,id,e,0)},finish=id=>{as(driver,'mt_driver_offer',{p_id:id,p_attempt:1,p_accept:true});act(driver,id,'picked_up',1);act(driver,id,'handed_off',1)};
 const net=async(url,o)=>{const u=new URL(url);if(u.host==='routes.googleapis.com')return Response.json({routes:[{distanceMeters:7644}]});if(u.pathname==='/auth/v1/user')return Response.json({id:cookie,email_confirmed_at:'2026-01-01'});
  const name=u.pathname.split('/').pop(),role=['hoc_external_request','hoc_merchant_notice'].includes(name)?'service_role':'authenticated';try{return Response.json(JSON.parse(sql(line(role,role==='service_role'?'':cookie,name,JSON.parse(o.body)))))}catch(e){net.last=e.message;return Response.json({},{status:400})}};
 const notice=async r=>(await handleMerchantPaid(r,{env:k=>env[k],fetchImpl:net})).json();
 // One request on the cookie tablet. Signed means paid with a pretend card; otherwise staff type in a receipt.
 const tablet=async (signed,test=true)=>{const ref='MONEY-'+(++n),extra=signed?{discountCents:0,taxCents:189,tipCents:500,confirmedTotalCents:4539}:{},r=await handleMerchantDelivery(new Request('https://hoc.example.test/api/merchant-delivery',{method:'POST',headers:{origin:'https://hoc.example.test','content-type':'application/json',authorization:'Bearer staff'},
   body:JSON.stringify({merchant:SHOP,action:'submit',deliveryAddress:'12 Fictional Street',deliveryCity:'Columbus',deliveryZip:'47201',externalRef:ref,requestId:uuid(),customerName:'Sample Guest',customerPhone:'+18125550188',pickupTime:new Date(Date.now()+36e5).toISOString(),subtotalCents:2700,confirmedDeliveryFeeCents:1150,...extra})}),{env:k=>env[k],fetchImpl:net});
  assert.equal(r.status,200,await r.text()+' '+(net.last||''));const id=sql(`select id from public.mi_tierra_orders where merchant_id='${SHOP}' and external_ref='${ref}'`);
  if(signed){const c=json(`select to_jsonb(k) from mt_private.hoc_checkouts k where order_id='${id}'`),gateway=test?'bogus':'shopify_payments',o=store.order(c,{test,payment_gateway_names:[gateway]});await notice(store.paid(o));if(!test)assert.equal((await notice(store.transaction(o))).result,'waiting','a test gateway never pays for a real order');assert.equal((await notice(store.transaction(o,{gateway}))).result,'confirmed')}
  else as(cookie,'hoc_payment_action',{p_id:id,p_action:'confirm',p_provider:'other-pos',p_reference:ref,p_total_cents:4000,p_delivery_cents:1150});
  return id};
 // A restaurant order paid at the register, 766 cents of fees.
 const place=()=>{const r=uuid();return sql(`set role service_role;select public.mt_place_delivery(jsonb_build_object('request_id','${r}','customer_name','Sample Guest','customer_phone','+18125550188','subtotal_cents',3000,'pickup_time',now(),'order_items',jsonb_build_array(jsonb_build_object('id','test','name','Sample food','qty',1))),jsonb_build_object('address','12 Fictional Street','city','Columbus','state','IN','zip','47201','distance_meters',4000,'driver_fee_cents',666,'hoc_fee_cents',100));reset role;select id from public.mi_tierra_orders where request_id='${r}'`).split('\n').at(-1)};
 const register=()=>{const id=place();as(mt,'hoc_payment_action',{p_id:id,p_action:'confirm',p_provider:'square',p_reference:'REG-'+(++n),p_total_cents:3976,p_delivery_cents:766});return id};
 const snap=()=>Object.fromEntries(Object.entries(TABLES).map(([t,by])=>[t,json(`select coalesce(jsonb_agg(to_jsonb(x)-'test'-'mode'-'voided_by'-case when '${t}'='driver_hours' then 'voided_at' else '' end order by ${by}),'[]') from mt_private.${t} x`)]));
 const settle=(m,cents,ref,test)=>as(operator,'hoc_pay_settle',{p_merchant:m,p_cents:cents,p_reference:ref,...(test===undefined?{}:{p_test:test})}),due=(m,test)=>as(operator,'hoc_pay_balances',test===undefined?{}:{p_test:test})[m]?.merchant_receivable??0;
 const cls=(t,where)=>sql(`select string_agg(distinct test::text,',') from mt_private.${t} where ${where}`);
 return {sql,json,as,act,offer,finish,tablet,register,place,snap,settle,due,cls};
}
const A='hoc_money_a',B='hoc_money_b',C='hoc_money_c',a=world(A),b=world(B),MIG=readFileSync(FILE,'utf8'),CHECK=readFileSync(new URL('../../supabase/test-money-preflight.sql',import.meta.url),'utf8'),stops=w=>w.sql(CHECK).split('\n').filter(x=>x.startsWith('stop|')).map(x=>Number(x.split('|')[2])),day=run('',`select (now() at time zone 'America/Indiana/Indianapolis')::date`),monday=run('',`select date_trunc('week',now() at time zone 'America/Indiana/Indianapolis')::date`),before=run('',`select (now() at time zone 'America/Indiana/Indianapolis')::date-1`);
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
 // Work logs and costs from before anyone was asked. Nobody can say what they were for.
 a.as(driver,'mt_driver_log_mileage',{p_id:uuid(),p_day:day,p_start:1000,p_end:1100});a.as(driver,'mt_driver_gps_log',{p_id:uuid(),p_day:before,p_miles:42});a.as(driver,'mt_driver_add_expense',{p_id:uuid(),p_day:day,p_category:'fuel',p_cents:400});a.as(driver,'mt_driver_set_minutes',{p_day:day,p_minutes:90});
 a.as(operator,'hoc_network_add_cost',{p_id:uuid(),p_merchant:SHOP,p_day:day,p_category:'processing',p_cents:77});
 // Before the upgrade everything was one pile. This is the problem being fixed.
 assert.equal(a.as(driver,'mt_driver_pnl',{p_start:day,p_end:day}).earnings.orders,4);
});
run('',`create database ${B} template ${A}`);
await proof('the upgrade keeps every record, and marks each one from its own proof',()=>{
 const before=a.snap();assert.deepEqual(stops(a),[0,0]);assert.deepEqual(a.snap(),before);a.sql(MIG);assert.deepEqual(a.snap(),before);for(const t of Object.keys(TABLES))assert.ok(before[t].length>0,t);
 for(const id of [...old.real,old.legacy])assert.equal(a.cls('driver_earnings',`order_id='${id}'`),'false');for(const id of old.real)assert.deepEqual([a.cls('hoc_payment_receipts',`order_id='${id}'`),a.cls('hoc_pay_journals',`order_id='${id}'`)],['false','false']);
 for(const id of old.test)for(const t of ['driver_earnings','hoc_payment_receipts','hoc_pay_journals'])assert.equal(a.cls(t,`order_id='${id}'`),'true');
 assert.equal(a.cls('hoc_payment_receipts',"provider='stripe' and order_id in (select order_id from mt_private.hoc_pay_attempts where charge_ref is not null)"),'true');assert.equal(a.cls('hoc_pay_journals',"kind in ('fee_collected','fee_refund')"),'true');
 for(const t of ['driver_mileage','driver_gps_runs','driver_expenses','driver_hours','hoc_network_costs'])assert.equal(a.sql(`select string_agg(distinct mode,',') from mt_private.${t}`),'unclassified',t+' is never guessed');
 assert.deepEqual([a.cls('hoc_pay_journals',"source_key='settle:mi-tierra:OLD-REAL'"),a.cls('hoc_pay_journals',"source_key='settle:cookie-paradise:OLD-TEST'")],['false','true']);
});
run('',`create database ${C} template ${A}`);
await proof('a journal with no proof of its side stops the upgrade and changes nothing',()=>{
 const id=uuid();b.sql(`select mt_private.hoc_pay_post('delivered:${id}','mi-tierra','${id}','delivered_weekly','{"merchant_receivable":766,"driver_payable":-666,"hoc_fee_revenue":-100}')`);const before=b.snap();assert.deepEqual(stops(b),[1,0],'the read-only check warns first');
 assert.throws(()=>b.sql(MIG),new RegExp('No proof says.*'+id));assert.deepEqual(b.snap(),before);
});
await proof('unclear settlements stop the upgrade and change nothing',async()=>{
 b.sql(`update mt_private.hoc_merchants set payment_proof='staff' where slug='${SHOP}'`);const id=await b.tablet(false);b.offer(cookie,id);b.finish(id);const before=b.snap();assert.deepEqual(stops(b),[1,1]);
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
 const pnl=()=>a.as(driver,'mt_driver_pnl',{p_start:day,p_end:day}),was=pnl();assert.deepEqual([was.earnings.orders,was.earnings.driver_cents,was.earnings.tip_cents,was.test.earnings.orders,was.test.earnings.driver_cents,was.test.earnings.tip_cents],[3,1998,0,1,1050,500]);
 const real=a.register();a.offer(mt,real);const seen=Object.fromEntries(a.as(driver,'mt_driver_jobs').map(j=>[j.id,j.delivery.test]));assert.deepEqual([seen[real],seen[old.moving]],[false,true]);a.finish(old.moving);a.finish(real);
 const now=pnl();assert.deepEqual([now.earnings.orders,now.earnings.driver_cents,now.test.earnings.orders,now.test.earnings.driver_cents,now.test.earnings.tip_cents],[4,2664,2,2100,1000]);assert.deepEqual(now.merchants.map(m=>[m.merchant_id,Number(m.driver_cents)]),[['mi-tierra',2664]]);
 const ops=a.as(driver,'mt_driver_operations',{p_day:day});assert.deepEqual([ops.earnings,ops.test_earnings],[now.earnings,now.test.earnings]);old.real.push(real);old.test.push(old.moving);
});
await proof('books export, operator report and scorecard count real orders only',()=>{
 const p={p_start:day,p_end:day},source=a.as(operator,'hoc_driver_earnings_source',p),report=a.as(operator,'hoc_network_report',p),ids=source.sources.map(s=>s.sourceId),tests=Number(a.sql('select count(*) from mt_private.driver_earnings where test'));
 for(const id of old.real)assert.ok(ids.includes(id));for(const id of old.test)assert.ok(!ids.includes(id));assert.equal(source.testDeliveriesExcluded,tests);assert.ok(tests>=2);reconcileDriverSource(report,source);
 assert.equal(summarizeNetwork(report).totals.hoc_cents,100*ids.length);const c=report.merchants.find(m=>m.merchant_id===SHOP);assert.deepEqual([c.orders,c.hoc_cents,c.driver_cents,c.test_orders],[0,0,0,2]);assert.equal(source.sources.find(x=>x.sourceId===old.legacy).inLedger,false);assert.ok(report.merchants.find(m=>m.merchant_id==='mi-tierra').off_ledger_orders>=1,'an old delivery that never posted is counted, not filled in');
 const week=t=>a.as(operator,'hoc_weekly_scorecard',{p_monday:monday,p_sandbox:t}),count=t=>Number(a.sql(`select count(*) from mt_private.hoc_payment_receipts where test=${t}`));assert.equal(week(false).paid_orders+week(true).paid_orders,count(false)+count(true));assert.equal(week(false).paid_orders,3);
 const base=Number(run('','select coalesce(sum(driver_cents),0) from mt_private.driver_earnings'));assert.equal(base,500,'one real delivery from legacy.sql');assert.equal(week(false).driver_fee_earned_cents,2664+base);assert.equal(week(false).hoc_refunds_cents,0);assert.equal(week(true).driver_tip_earned_cents,1000);assert.ok(week(true).hoc_refunds_cents>0);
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
await proof('miles, hours, expenses and costs: real or test is chosen when saved, and old entries stay unmarked',()=>{
 const pnl=()=>a.as(driver,'mt_driver_pnl',{p_start:before,p_end:day}),work=x=>[x.miles_tenths,x.minutes,x.expenses.reduce((t,e)=>t+e.cents,0)],rate=()=>driverPnl(pnl()),mode=(m,x={})=>({...x,p_mode:m});
 assert.deepEqual([work(pnl()),work(pnl().test),work(pnl().unclassified)],[[0,0,0],[0,0,0],[142,90,400]],'old entries are in neither total');
 assert.deepEqual(pnl().unclassified.entries.map(x=>[x.kind,x.amount]).sort(),[['expense',400],['gps',42],['hours',90],['odometer',100]]);assert.deepEqual([rate().profit,rate().profitPerHour,rate().ordersPerHour,rate().cashMargin],[null,null,null,null]);
 const miles={p_id:uuid(),p_day:day,p_start:2000,p_end:2050},spend={p_id:uuid(),p_day:day,p_category:'parking',p_cents:250};
 for(const m of ['real','test'])assert.equal(a.as(driver,'mt_driver_set_minutes',mode(m,{p_day:day,p_minutes:m==='real'?120:60})),true);
 for(let twice=0;twice<2;twice++){a.as(driver,'mt_driver_log_mileage',mode('real',miles));a.as(driver,'mt_driver_add_expense',mode('test',spend))}
 assert.throws(()=>a.as(driver,'mt_driver_log_mileage',mode('test',miles)),/conflict/i,'a repeat cannot switch sides');assert.throws(()=>a.as(driver,'mt_driver_add_expense',mode('real',spend)),/conflict/i);assert.throws(()=>a.as(driver,'mt_driver_add_expense',spend),/conflict/i);
 assert.throws(()=>a.as(driver,'mt_driver_log_mileage',mode('test',{...miles,p_id:uuid()})),/overlap/,'the same miles are never both');
 for(const m of ['unclassified','Real','','both'])assert.throws(()=>a.as(driver,'mt_driver_set_minutes',mode(m,{p_day:day,p_minutes:1})),/Choose real or test/);
 assert.throws(()=>a.as(driver,'mt_driver_set_minutes',mode('test',{p_day:day,p_minutes:1300})),/24 hours/);
 for(const t of ['driver_mileage','driver_gps_runs','driver_expenses','driver_hours','hoc_network_costs'])assert.throws(()=>a.sql(`update mt_private.${t} set mode='real' where mode<>'real'`),/never changed/,t);
 assert.deepEqual([work(pnl()),work(pnl().test)],[[50,120,0],[0,60,250]]);
 // The driver removes the old entries. Only then is a take-home shown. The rows are kept.
 const rows=a.sql('select count(*) from mt_private.driver_hours');assert.equal(a.as(mt,'mt_is_driver'),false);assert.throws(()=>a.as(mt,'mt_driver_void_minutes',{p_day:day}),/Driver only/);
 for(const x of pnl().unclassified.entries)x.kind==='hours'?a.as(driver,'mt_driver_void_minutes',{p_day:x.day}):a.as(driver,{odometer:'mt_driver_void_mileage',gps:'mt_driver_gps_void',expense:'mt_driver_void_expense'}[x.kind],{p_id:x.id});
 assert.deepEqual(work(pnl().unclassified),[0,0,0]);assert.equal(a.sql('select count(*) from mt_private.driver_hours'),rows);assert.deepEqual([a.as(driver,'mt_driver_void_minutes',{p_day:day}),work(pnl())],[false,[50,120,0]],'real hours cannot be set aside this way');
 const p=rate();assert.equal(p.gross,2664+1050,'four Mi Tierra orders and the real cookie order from the settlement proof');assert.equal(p.ordersPerHour,2.5,'five real orders over two real hours, not three');assert.equal(p.profit,3714-Math.round(5*(3.5/17+.2)*100));
 // An older app that does not ask makes the figure unknown again.
 a.as(driver,'mt_driver_add_expense',{...spend,p_id:uuid()});assert.equal(rate().profit,null);a.as(driver,'mt_driver_void_expense',{p_id:pnl().unclassified.entries[0].id});
});
await proof('operator costs and the weekly scorecard use the same sides',()=>{
 const report=()=>a.as(operator,'hoc_network_report',{p_start:day,p_end:day}),shop=()=>summarizeNetwork(report()).merchants.find(m=>m.merchant_id===SHOP),week=t=>a.as(operator,'hoc_weekly_scorecard',{p_monday:monday,p_sandbox:t}),cost=(m,cents,merchant=SHOP)=>a.as(operator,'hoc_network_add_cost',{p_id:uuid(),p_merchant:merchant,p_day:day,p_category:'processing',p_cents:cents,...(m?{p_mode:m}:{})});
 assert.deepEqual([shop().cost_cents,shop().unclassified_cost_cents,shop().contribution_cents],[0,77,null]);assert.equal(summarizeNetwork(report()).totals.contribution_cents,null);assert.equal(week(false).unclassified_cost_cents,77);assert.equal(scorecard(week(false)).hocProcessingCents,null);
 cost('real',30);cost('test',900);const old=report().costs.find(c=>c.mode==='unclassified');a.as(operator,'hoc_network_void_cost',{p_id:old.id});
 assert.deepEqual([shop().cost_cents,shop().unclassified_cost_cents],[30,0]);assert.notEqual(summarizeNetwork(report()).totals.contribution_cents,null);assert.deepEqual([week(false).hoc_processing_cents,week(true).hoc_processing_cents],[30,900]);
 assert.throws(()=>cost('maybe',1),/Choose real or test/);
 a.sql(`insert into mt_private.hoc_driver_codes values('${driver}','07',false) on conflict do nothing`);const d=t=>week(t).drivers.find(x=>x.code==='07');assert.deepEqual([d(false).minutes,d(false).miles_tenths,d(true).minutes,d(true).miles_tenths],[120,50,60,null]);
});
await proof('gates are unchanged: with HOC Pay off, real settlement stays shut and live payment proof stays locked',()=>{
 a.sql('update mt_private.hoc_pay_gate set sandbox_enabled=false');assert.throws(()=>a.settle('mi-tierra',1,'OFF-1'),/off/);assert.throws(()=>a.settle(SHOP,1,'OFF-1'),/off/);assert.equal(a.due(SHOP,true),0);assert.throws(()=>a.sql('update mt_private.hoc_paid_gate set live_enabled=true'),/check constraint/);
});
await proof('every ledger entry balances on its own side, and no order has pay on two sides',()=>{
 assert.equal(a.sql('select count(*) from (select j.id from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id group by j.id having sum(e.cents)<>0) x'),'0');
 assert.equal(a.sql('select count(*) from mt_private.driver_earnings e join mt_private.hoc_payment_receipts r using(order_id) where r.test<>e.test'),'0');assert.equal(a.sql("select count(*) from mt_private.driver_earnings e join mt_private.hoc_pay_journals j using(order_id) where j.kind like 'delivered%' and j.test<>e.test"),'0');
});

// Live payments are locked shut by database checks. Only in this throwaway copy the locks are taken
// off, so the real side can be followed through tips and refunds. The provider is still pretend.
await proof('real and test together: fee, tip, HOC fee, refunds and settlement agree everywhere',async()=>{
 const c=world(C),ACCOUNT='acct_flowtest1',MI='mi-tierra';
 c.sql(['hoc_pay_consents','hoc_pay_accounts','hoc_pay_quotes','hoc_pay_attempts','hoc_pay_delivery_quotes'].map(t=>`do $$declare k text;begin for k in select conname from pg_constraint where conrelid=to_regclass('mt_private.${t}') and pg_get_constraintdef(oid) like '%mode%sandbox%' loop execute format('alter table mt_private.${t} drop constraint %I',k);execute 'alter table mt_private.${t} alter column mode set default ''live''';end loop;end$$;`).join('')
  +`do $$declare k text;begin select conname into k from pg_constraint where conrelid='mt_private.hoc_paid_gate'::regclass and pg_get_constraintdef(oid) like '%NOT live_enabled%';execute format('alter table mt_private.hoc_paid_gate drop constraint %I',k);end$$;update mt_private.hoc_paid_gate set live_enabled=true;update mt_private.hoc_pay_gate set sandbox_enabled=true;update mt_private.hoc_merchants set intake_enabled=true where slug='${MI}';`);
 const buyer=uuid(),place=uuid();c.sql(`insert into mt_private.hoc_pay_accounts(merchant_id,account_ref,platform_ref,bound_by) select merchant_id,account_ref,platform_ref,bound_by from mt_private.hoc_pay_accounts where merchant_id='${MI}' and account_ref='${ACCOUNT}' limit 1;insert into auth.users values('${buyer}','money-buyer@example.test',now());insert into mt_private.hoc_pay_profiles(user_id,name,phone) values('${buyer}','Sample Guest','+18125550188');insert into mt_private.hoc_pay_addresses(id,user_id,label,address,city,zip) values('${place}','${buyer}','Home','12 Fictional Street','Columbus','47201');`);
 const rpc=async(name,x)=>{const out=c.sql(line('service_role','',name,x));return out?JSON.parse(out):null},sim=stripeSimulator({accounts:[ACCOUNT],tag:'money'}),flow=makePayFlow({store:rpc,stripe:makeStripeSandbox({secretKey:'rk_test_simulated',platformAccountId:sim.PLATFORM,fetchImpl:sim.fetchImpl})});
 const ENV={HOC_PAY_SANDBOX_ENABLED:'true',MT_SUPABASE_URL:'https://records.example.test',MT_SUPABASE_ANON_KEY:'anon',MT_SUPABASE_SERVICE_KEY:'service',HOC_PAY_STRIPE_TEST_KEY:'rk_test_simulated',HOC_PAY_STRIPE_TEST_PUBLISHABLE_KEY:'pk_test_simulated',HOC_PAY_STRIPE_PLATFORM:sim.PLATFORM,MT_GOOGLE_ROUTES_KEY:'simulated'};
 const net=async(url,o)=>{const u=new URL(url);if(u.host==='routes.googleapis.com')return Response.json({routes:[{distanceMeters:7644}]});if(u.origin!==ENV.MT_SUPABASE_URL)return sim.fetchImpl(url,o);if(u.pathname==='/auth/v1/user')return Response.json({id:buyer,email_confirmed_at:'2026-01-01'});
  try{const v=await rpc(u.pathname.split('/').pop(),JSON.parse(o.body));return v===null?new Response(null,{status:204}):Response.json(v)}catch(e){net.last=e.message;return Response.json({},{status:400})}};
 const api=async body=>{const r=await handlePay(new Request('https://hoc.example.test/api/hoc-pay',{method:'POST',headers:{origin:'https://hoc.example.test','content-type':'application/json',authorization:'Bearer mine'},body:JSON.stringify(body)}),{env:k=>ENV[k],fetchImpl:net}),j=await r.json();assert.equal(r.status,200,JSON.stringify(j)+(net.last??''));return j};
 const consentId=uuid(),setup=await flow.startCard({userId:buyer,consentId,termsVersion:'sandbox-1'});sim.saveCard(setup.setupIntentId);await flow.finishCard({userId:buyer,consentId});
 // A card order on Mi Tierra: $10.50 delivery, $1.00 HOC fee and the tip.
 const card=async tipCents=>{const {quote:q}=await api({action:'quote',quoteId:uuid(),merchant:MI,addressId:place,cart:'sample-small'}),totalCents=q.total_cents+tipCents,{orderId}=await api({action:'checkout',quoteId:q.quote_id,tipCents,totalCents});await api({action:'pay',orderId,consentId,totalCents});const pi=sim.made('payment_intent').at(-1);sim.confirm(pi.id);await api({action:'check',orderId});return {id:orderId,pi,find:()=>rpc('hoc_pay_find',{p_account:ACCOUNT,p_intent:pi.id})}};
 const see=(from=day)=>{const p={p_start:from,p_end:day},source=c.as(operator,'hoc_driver_earnings_source',p),report=c.as(operator,'hoc_network_report',p);reconcileDriverSource(report,source);return {source,report,totals:summarizeNetwork(report).totals,mine:c.as(driver,'mt_driver_pnl',p),row:id=>source.sources.find(x=>x.sourceId===id),books:(t,m)=>c.json(`select coalesce(jsonb_object_agg(account,cents),'{}') from (select account,sum(cents) cents from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where j.test=${t} and ${m?`j.merchant_id='${m}'`:'true'} group by 1) x`)}};
 const money=x=>[x.driverFeeCents,x.driverTipCents,x.driverEarnedCents,x.hocEarnedCents,x.merchantOwesCents,x.collectedCents,x.refundedBeforeCents];assert.equal(see().totals.contribution_cents,null,'the old unmarked cost');for(const x of see().report.costs)c.as(operator,'hoc_network_void_cost',{p_id:x.id});const was=see();assert.notEqual(was.totals.contribution_cents,null);
 // 1. Paid at the merchant with a $5.00 tip: $15.50 to the driver, $1.00 to HOC, $16.50 owed.
 const shopReal=await c.tablet(true,false);assert.equal(c.cls('hoc_payment_receipts',`order_id='${shopReal}'`),'false');c.offer(cookie,shopReal);c.finish(shopReal);assert.deepEqual(money(see().row(shopReal)),[1050,500,1550,100,1650,0,0]);
 // 2. Paid by card with a $3.00 tip, delivered, then refunded in full. The driver keeps $13.50. HOC carries the $14.50.
 const late=await card(300);c.offer(mt,late.id);c.finish(late.id);assert.deepEqual(money(see().row(late.id)),[1050,300,1350,100,0,1450,0]);const kept=see();
 sim.refund(late.pi.id,late.pi.amount,1450);await flow.sync(await late.find());let now=see();assert.deepEqual(now.row(late.id),kept.row(late.id),'a later refund never changes the delivery line');assert.deepEqual(now.mine.earnings,kept.mine.earnings);
 assert.deepEqual(now.source.refundCosts.map(x=>[x.orderId,x.feeCents,x.tipCents]),[[late.id,1150,300]]);assert.equal(kept.totals.contribution_cents-now.totals.contribution_cents,1450);assert.equal(now.totals.hoc_cents,kept.totals.hoc_cents,'revenue and its refund are separate lines');
 // 3. The tip is refunded before the driver has the order: no tip is owed and nobody loses money.
 const noTip=await card(500);await flow.refundTip(await noTip.find());c.as(mt,'hoc_pay_release_hold',{p_order:noTip.id});c.offer(mt,noTip.id);c.finish(noTip.id);assert.deepEqual(money(see().row(noTip.id)),[1050,0,1050,100,0,1150,0]);
 // 4. $7.00 of the fees is refunded before delivery. The driver is still owed all of it, and HOC covers the gap.
 const early=await card(200);sim.refund(early.pi.id,700,700);await flow.sync(await early.find());c.as(mt,'hoc_pay_release_hold',{p_order:early.id});c.offer(mt,early.id);c.finish(early.id);now=see();assert.deepEqual(money(now.row(early.id)),[1050,200,1250,100,0,650,700]);
 assert.deepEqual(now.source.refundCosts.find(x=>x.orderId===early.id).feeCents,700);
 // 5. Confirmed by staff while HOC Pay is off: the shop's debt is recorded at once, exactly once.
 const stuck=await card(400),debt=()=>see().books(false,MI).merchant_receivable??0,before5=debt();c.sql('update mt_private.hoc_pay_gate set sandbox_enabled=false');const off=c.register();c.offer(mt,off);c.finish(off);now=see();assert.deepEqual([now.row(off).inLedger,...money(now.row(off))],[true,666,0,666,100,766,0,0]);const shop=x=>x.report.merchants.find(m=>m.merchant_id===MI);
 assert.deepEqual([debt()-before5,shop(now).owes_now_cents],[766,debt()]);assert.equal(c.cls('hoc_pay_journals',`order_id='${off}'`),'false');assert.equal(c.sql(`select mt_private.hoc_pay_post('delivered:${off}','${MI}','${off}','delivered_weekly','{"merchant_receivable":766,"driver_payable":-666,"hoc_fee_revenue":-100}')`),'f','never twice');
 assert.throws(()=>c.settle(MI,766,'OFF-WEEK'),/off/,'recording a settlement still waits for HOC Pay');
 // A card order already paid when HOC Pay was turned off: the driver keeps the fee and the tip, and it is not the shop's debt.
 c.offer(mt,stuck.id);c.finish(stuck.id);now=see();assert.deepEqual([now.row(stuck.id).inLedger,...money(now.row(stuck.id))],[true,1050,400,1450,100,0,1550,0]);assert.equal(shop(now).owes_now_cents,debt());assert.equal(debt()-before5,766);assert.equal(c.due(MI),0,'the separate balance lookup stays closed too');
 assert.equal(shop(now).off_ledger_orders,shop(was).off_ledger_orders,'nothing new is missing from the ledger');
 // 6. Test work by the same driver for the same shop, on the same day.
 const pretend=await c.tablet(true);c.offer(cookie,pretend);c.finish(pretend);const end=see();assert.deepEqual([end.source.sources.length,end.totals.orders,end.mine.earnings.orders],[now.source.sources.length,now.totals.orders,now.mine.earnings.orders]);assert.equal(end.source.testDeliveriesExcluded,now.source.testDeliveriesExcluded+1);
 // Every report against the ledger, cent for cent.
 const real=end.books(false),on=end.source.sources.filter(x=>x.inLedger),sum=(xs,k)=>xs.reduce((t,x)=>t+x[k],0),settled=real.settlement_cash??0;
 assert.equal(-real.driver_payable,sum(on,'driverFeeCents'));assert.equal(-real.driver_tip_payable,sum(on,'driverTipCents'));assert.equal(-real.hoc_fee_revenue,sum(on,'hocEarnedCents'));assert.equal(real.merchant_receivable,sum(on,'merchantOwesCents')-settled);
 assert.equal(real.fee_refund_cost+real.tip_refund_cost,sum(end.source.refundCosts,'feeCents')+sum(end.source.refundCosts,'tipCents'));assert.equal(Object.values(real).reduce((t,x)=>t+x,0),0);assert.equal(Object.values(end.books(true)).reduce((t,x)=>t+x,0),0);
 const d=end.source.drivers.find(x=>x.driver_id===driver);assert.deepEqual([d.orders,d.fee_cents,d.tip_cents],[end.mine.earnings.orders,end.mine.earnings.driver_cents,end.mine.earnings.tip_cents],'the driver screen and the books say the same');
 assert.deepEqual([end.totals.driver_cents,end.totals.tip_cents],[sum(end.source.sources,'driverFeeCents'),sum(end.source.sources,'driverTipCents')]);assert.equal(end.totals.refund_cost_cents,2150);
 const w=c.as(operator,'hoc_weekly_scorecard',{p_monday:monday,p_sandbox:false});const all=see(monday).totals;assert.deepEqual([w.driver_tip_earned_cents,w.driver_fee_earned_cents],[all.tip_cents,all.driver_cents]);
 // The shop's real debt is settled alone. The pretend debt is untouched.
 const test=c.due(SHOP,true);assert.equal(c.due(SHOP),1650);const owed=()=>see().report.merchants.find(m=>m.merchant_id===SHOP).owes_now_cents;assert.equal(owed(),1650,'the pretend debt is not in it');assert.equal(c.settle(SHOP,1650,'REAL-WEEK').due_cents,0);assert.equal(owed(),0);assert.equal(c.due(SHOP,true),test);assert.ok(test>0);
 // The operator's shop account, added on top. Same ledger, real side only, and no card money in it.
 c.sql(readFileSync(new URL('../../supabase/shop-payments.sql',import.meta.url),'utf8'));const acct=m=>c.as(operator,'hoc_shop_account',{p_merchant:m}),mi=acct(MI),ck=acct(SHOP);
 assert.equal(mi.owes_now_cents,debt());assert.ok(mi.deliveries.some(d=>d.order_id===off));for(const id of [stuck.id,late.id,early.id,noTip.id])assert.ok(!mi.deliveries.some(d=>d.order_id===id),'card orders are never a shop debt');
 assert.throws(()=>c.as(mt,'hoc_payment_action',{p_id:stuck.id,p_action:'confirm',p_provider:'square',p_reference:'BY-HAND',p_total_cents:9999,p_delivery_cents:1150}),/unavailable/,'staff cannot also confirm a card order by hand');
 assert.deepEqual([ck.owes_now_cents,ck.delivered_cents,ck.paid_cents,ck.deliveries.map(d=>[d.order_id,d.driver_fee_cents,d.tip_cents,d.hoc_fee_cents,d.owed_cents])],[0,1650,1650,[[shopReal,1050,500,100,1650]]]);assert.deepEqual(ck.payments.map(x=>[x.reference,x.can_void]),[['REAL-WEEK',false]]);
 // The same money cannot go in twice, once through each door.
 const more=await c.tablet(true,false);c.offer(cookie,more);c.finish(more);const put=(ref,cents)=>c.as(operator,'hoc_shop_payment_record',{p_id:uuid(),p_merchant:SHOP,p_cents:cents,p_reference:ref,p_received:day});assert.throws(()=>put('real-week',100),/already recorded/);
 assert.equal(put('Check 7',650).owes_now_cents,1000);for(const ref of ['Check 7','check 7'])assert.throws(()=>c.settle(SHOP,650,ref),/already used/);assert.equal(c.due(SHOP),1000);assert.equal(c.due(SHOP,true),test);
});
