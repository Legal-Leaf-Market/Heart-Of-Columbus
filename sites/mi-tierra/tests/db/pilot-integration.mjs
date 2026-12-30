// Disposable database only, called by run.sh. Five merchants, each with its own staff and its own
// simulated payment account, three drivers, one customer. Every person and account is invented.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {makeStripeSandbox} from '../../netlify/lib/hoc-pay.mjs';
import {makePayFlow} from '../../netlify/lib/hoc-pay-flow.mjs';
import {handlePay} from '../../netlify/functions/hoc-pay.mjs';
import {reconcileSettlementBatch} from '../../app/settlement-reconciliation.mjs';
import {paymentAllocation} from '../../app/merchant-dispatch-policy.mjs';
import {refundAfterDelivery,routeBlocks} from '../../app/pilot-defaults.mjs';
import {freezeTerms,recordFulfillment,settle} from '../../app/fulfillment-mode.mjs';
import {milestone,scorecard} from '../../app/weekly-scorecard.mjs';
import {stripeSimulator} from '../fixtures/stripe-simulator.mjs';
const [cmd,...base]=process.argv.slice(2);
const sql=text=>{const r=spawnSync(cmd,[...base,'-v','ON_ERROR_STOP=1','-qAt'],{input:text,encoding:'utf8'});if(r.status)throw new Error(r.stderr.trim());return r.stdout.trim()};
const lit=v=>v===null||v===undefined?'null':typeof v==='number'||typeof v==='boolean'?String(v):`'${(typeof v==='object'?JSON.stringify(v):String(v)).replaceAll("'","''")}'`;
const call=(role,who,name,args)=>{const out=sql(`set request.jwt.claim.sub='${who||''}';set role ${role};select to_jsonb(public.${name}(${Object.entries(args).map(([k,v])=>`${k}=>${lit(v)}`).join(',')}));`);return out?JSON.parse(out):null};
const store=async(name,args)=>call('service_role','',name,args),as=(who,name,args={})=>call('authenticated',who,name,args);
const proof=async(name,fn)=>{try{await fn();console.log('PASS pilot: '+name)}catch(e){console.log('FAIL pilot: '+name);throw e}};
let n=0;const uuid=()=>`90000000-0000-4000-8000-${String(++n).padStart(12,'0')}`;
const SHOPS=['mi-tierra','cookie-paradise','apna-kitchen','zwanzigz-pizza-and-brewing','winnie-mochi-donut'].map((slug,i)=>({slug,staff:uuid(),account:`acct_pilot${i+1}`,tip:[0,300,500,1234,1][i]}));
const [buyer,stranger,d1,d2,operator,d3]=Array.from({length:6},uuid),DRIVERS=[d1,d2,d3],at=(slug)=>SHOPS.find(s=>s.slug===slug);
sql(`update mt_private.hoc_pay_gate set sandbox_enabled=true;update mt_private.hoc_pay_accounts set revoked_at=now() where revoked_at is null;update mt_private.driver_presence set available=false;
insert into auth.users values('${buyer}','pilot-buyer@example.test',now()),('${stranger}','pilot-stranger@example.test',now()),('${d1}','pilot-d1@example.test',now()),('${d2}','pilot-d2@example.test',now()),('${d3}','pilot-d3@example.test',now()),('${operator}','pilot-operator@example.test',now()),${SHOPS.map((s,i)=>`('${s.staff}','pilot-staff${i}@example.test',now())`).join()};
insert into mt_private.driver_invited(email) values('pilot-d1@example.test'),('pilot-d2@example.test'),('pilot-d3@example.test');insert into mt_private.hoc_network_operators values('${operator}');
insert into public.mi_tierra_staff(user_id,name) values('${SHOPS[0].staff}','Sample Staff');insert into mt_private.hoc_merchant_staff values ${SHOPS.slice(1).map(s=>`('${s.slug}','${s.staff}')`).join()};
update mt_private.hoc_merchants set intake_enabled=false;update mt_private.hoc_merchants set pickup_address='Synthetic pickup '||slug where pickup_address is null;
insert into mt_private.hoc_pay_profiles(user_id,name,phone) values('${buyer}','Sample Guest','+18125550188');`);
const place=uuid();sql(`insert into mt_private.hoc_pay_addresses(id,user_id,label,address,city,zip) values('${place}','${buyer}','Home','12 Fictional Street','Columbus','47201')`);
const sim=stripeSimulator({accounts:SHOPS.map(s=>s.account),tag:'pilot'}),flow=makePayFlow({store,stripe:makeStripeSandbox({secretKey:'rk_test_simulated',platformAccountId:sim.PLATFORM,fetchImpl:sim.fetchImpl})});
const ENV={HOC_PAY_SANDBOX_ENABLED:'true',MT_SUPABASE_URL:'https://records.example.test',MT_SUPABASE_ANON_KEY:'anon',MT_SUPABASE_SERVICE_KEY:'service',HOC_PAY_STRIPE_TEST_KEY:'rk_test_simulated',HOC_PAY_STRIPE_TEST_PUBLISHABLE_KEY:'pk_test_simulated',HOC_PAY_STRIPE_PLATFORM:sim.PLATFORM,MT_GOOGLE_ROUTES_KEY:'simulated'};let meters=7644;
const net=async(url,o)=>{const u=new URL(url);if(u.host==='routes.googleapis.com')return Response.json({routes:[{distanceMeters:meters}]});if(u.origin!==ENV.MT_SUPABASE_URL)return sim.fetchImpl(url,o);
 if(u.pathname==='/auth/v1/user')return Response.json({id:{'Bearer mine':buyer,'Bearer theirs':stranger}[o.headers.authorization],email_confirmed_at:'2026-01-01'});
 try{const v=await store(u.pathname.split('/').pop(),JSON.parse(o.body));return v===null?new Response(null,{status:204}):Response.json(v)}catch{return Response.json({},{status:400})}};
const api=async(body,who='mine')=>{const r=await handlePay(new Request('https://hoc.example.test/api/hoc-pay',{method:'POST',headers:{origin:'https://hoc.example.test','content-type':'application/json',authorization:'Bearer '+who},body:JSON.stringify(body)}),{env:k=>ENV[k],fetchImpl:net});return {status:r.status,...await r.json()}};
const quote=(slug,who)=>api({action:'quote',quoteId:uuid(),merchant:slug,addressId:place,cart:'sample-small'},who);
const act=(who,o,event,attempt,reason=null)=>as(who,'mt_delivery_action',{p_id:o,p_event:event,p_attempt:attempt,p_reason:reason,p_confirm:true});
const row=o=>JSON.parse(sql(`select to_jsonb(d)||jsonb_build_object('merchant_id',r.merchant_id) from public.mi_tierra_deliveries d join public.mi_tierra_orders r on r.id=d.order_id where d.order_id='${o}'`));
const monday=sql(`select date_trunc('week',now() at time zone 'America/Indiana/Indianapolis')::date`),week=(p_sandbox=false)=>as(operator,'hoc_weekly_scorecard',{p_monday:monday,p_sandbox});
const grew=(a,b,k)=>b[k]-a[k],before={real:week(),test:week(true)};
const books=o=>JSON.parse(sql(`select coalesce(jsonb_object_agg(account,cents),'{}') from (select account,sum(cents) cents from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where j.order_id='${o}' group by 1 having sum(cents)<>0) x`));
await proof('each merchant connects its own account; other staff cannot',async()=>{
 for(const [i,s] of SHOPS.entries()){await assert.rejects(store('hoc_pay_bind_merchant',{p_actor:SHOPS[(i+1)%5].staff,p_merchant:s.slug,p_platform:sim.PLATFORM,p_account:s.account}),/unavailable/);await store('hoc_pay_bind_merchant',{p_actor:s.staff,p_merchant:s.slug,p_platform:sim.PLATFORM,p_account:s.account})}
});
await proof('a connected merchant with intake off is not listed and gets no price',async()=>{assert.deepEqual(as(buyer,'hoc_pay_shops'),[]);for(const s of SHOPS)assert.equal((await quote(s.slug)).status,422)});
// Disposable database only. Production intake stays off.
sql(`update mt_private.hoc_merchants set intake_enabled=true where slug in (${SHOPS.map(s=>lit(s.slug)).join()})`);
const consentId=uuid(),setup=await flow.startCard({userId:buyer,consentId,termsVersion:'sandbox-1'});sim.saveCard(setup.setupIntentId);await flow.finishCard({userId:buyer,consentId});
await proof('five merchants: order, tip and exact split on that merchant account only',async()=>{
 assert.equal(as(buyer,'hoc_pay_shops').length,5);
 for(const s of SHOPS){const {quote:q}=await quote(s.slug);assert.equal(q.driver_fee_cents,1050);const total=q.total_cents+s.tip,b=await api({action:'checkout',quoteId:q.quote_id,tipCents:s.tip,totalCents:total});s.order=b.orderId;s.quoteId=q.quote_id;assert.equal(row(s.order).merchant_id,s.slug);
  assert.throws(()=>{act(s.staff,s.order,'accepted',0);act(s.staff,s.order,'ready',0)},/./,'unpaid order cannot be made ready');
  const p=await api({action:'pay',orderId:s.order,consentId,totalCents:total});assert.equal(p.accountId,s.account);s.pi=sim.made('payment_intent').at(-1);assert.deepEqual([s.pi.amount,s.pi.application_fee_amount,s.pi.metadata.hoc_merchant],[total,1150+s.tip,s.slug]);assert.equal(sim.calls.filter(c=>c.method==='POST'&&c.path==='/payment_intents').at(-1).account,s.account);
  assert.equal(paymentAllocation({orderId:s.order,merchantId:s.slug,quoteVersion:'v2',dispatchMode:'HOC_POOL',productClass:'ordinary',inHouseOnly:false,deliveryFeeCents:1050,tipCents:s.tip,hocFeeCents:100}).applicationFeeCents,s.pi.application_fee_amount,'dispatch policy and payment agree');}
});
await proof('a payment on one merchant account never pays another merchant order',async()=>{
 for(const [i,s] of SHOPS.entries()){sim.confirm(s.pi.id);const o=SHOPS[(i+1)%5],[a]=JSON.parse(sql(`select jsonb_agg(to_jsonb(a)) from mt_private.hoc_pay_attempts a where order_id='${s.order}'`));s.attempt=a;
  await assert.rejects(store('hoc_pay_receipt',{p_attempt:a.id,p_account:o.account,p_intent:s.pi.id,p_charge:s.pi.latest_charge.id,p_total_cents:s.pi.amount,p_fee_cents:s.pi.application_fee_amount}),/does not match/);
  await assert.rejects(store('hoc_pay_receipt',{p_attempt:a.id,p_account:s.account,p_intent:o.pi.id,p_charge:s.pi.latest_charge.id,p_total_cents:s.pi.amount,p_fee_cents:s.pi.application_fee_amount}),/does not match/);
  assert.equal((await api({action:'check',orderId:s.order},'theirs')).status,'none');assert.equal(row(s.order).payment_status,'awaiting');
  assert.equal((await api({action:'check',orderId:s.order})).status,'paid');const d=row(s.order);assert.deepEqual([d.payment_status,d.payment_provider,d.payment_total_cents,d.payment_delivery_cents],['confirmed','stripe',s.pi.amount,1150]);}
 assert.equal(sql(`select count(distinct r.merchant_id)||'/'||count(*) from mt_private.hoc_payment_receipts r where order_id in (${SHOPS.map(s=>lit(s.order)).join()})`),'5/5');
});
await proof('staff see and move only their own merchant orders',async()=>{
 for(const [i,s] of SHOPS.entries()){const o=SHOPS[(i+1)%5];assert.equal(sql(`set request.jwt.claim.sub='${s.staff}';set role authenticated;select count(*) from public.mi_tierra_orders where id in ('${s.order}','${o.order}')`),'1');assert.throws(()=>act(o.staff,s.order,'accepted',row(s.order).attempt));
  if(row(s.order).status==='new')act(s.staff,s.order,'accepted',0);act(s.staff,s.order,'ready',0)}
});
await proof('three drivers: one claims, the others see no customer and cannot act',async()=>{
 for(const d of DRIVERS)as(d,'mt_driver_set_available',{p_available:true});
 for(const [i,s] of SHOPS.entries()){s.driver=DRIVERS[i%3];act(s.staff,s.order,'assigned',0);assert.equal(as(s.driver,'mt_driver_offer',{p_id:s.order,p_attempt:1,p_accept:true}),true);
  for(const rival of DRIVERS.filter(d=>d!==s.driver)){
  assert.throws(()=>as(rival,'mt_driver_offer',{p_id:s.order,p_attempt:1,p_accept:true}),/changed/);assert.throws(()=>act(rival,s.order,'picked_up',1));assert.throws(()=>as(rival,'hoc_driver_attest_coverage',{p_kind:'service_driving_started',p_token:uuid(),p_order:s.order,p_attempt:1}),/claimed/);
  assert.doesNotMatch(JSON.stringify(as(rival,'mt_driver_jobs').filter(j=>j.id===s.order)),/Sample Guest|Fictional|8125550188/);}}
 for(const f of ['hoc_recovery_queue'])for(const who of [d1,SHOPS[1].staff,buyer])assert.throws(()=>as(who,f),/operator/i);
});
await proof('recovery: operator returns an order, another driver finishes it, one payday only',async()=>{
 const s=SHOPS[0];act(d1,s.order,'picked_up',1);assert.throws(()=>as(d1,'hoc_recover_to_counter',{p_id:s.order,p_attempt:1,p_driver:d1,p_status:'picked_up',p_reason:'driver_unavailable',p_confirm:true}),/operator/i);
 as(operator,'hoc_recover_to_counter',{p_id:s.order,p_attempt:1,p_driver:d1,p_status:'picked_up',p_reason:'driver_unavailable',p_confirm:true});assert.throws(()=>act(d1,s.order,'handed_off',1));
 act(s.staff,s.order,'rescheduled',1);as(d2,'mt_driver_offer',{p_id:s.order,p_attempt:2,p_accept:true});s.driver=d2;s.at=2;assert.equal(row(s.order).payment_status,'confirmed');
});
await proof('delivery: driver owed fee and tip, HOC keeps one dollar, per merchant',async()=>{
 for(const s of SHOPS){const a=s.at||1,shown=as(s.driver,'mt_driver_jobs').find(j=>j.id===s.order).delivery;assert.deepEqual([shown.driver_fee_cents,shown.tip_cents],[1050,s.tip]);act(s.driver,s.order,'picked_up',a);act(s.driver,s.order,'handed_off',a);assert.deepEqual(books(s.order),{processor_balance:1150+s.tip,driver_payable:-1050,hoc_fee_revenue:-100,...(s.tip?{driver_tip_payable:-s.tip}:{})})}
 const e=JSON.parse(sql(`select jsonb_agg(to_jsonb(e)) from mt_private.driver_earnings e where order_id in (${SHOPS.map(s=>lit(s.order)).join()})`));assert.equal(e.length,5);for(const x of e){const s=at(x.merchant_id);assert.deepEqual([x.order_id,x.driver_id,x.driver_cents,x.hoc_cents],[s.order,s.driver,1050,100])}
 assert.throws(()=>as(d1,'hoc_driver_earnings_source',{p_start:e[0].day,p_end:e[0].day}),/operator/i);const mine=as(d1,'mt_driver_pnl',{p_start:e[0].day,p_end:e[0].day}).test.earnings;assert.equal(mine.orders,SHOPS.filter(s=>s.driver===d1).length);
 // Each driver's own screen holds only their pay, and repeating a handoff never pays twice.
 const own=()=>DRIVERS.map(d=>{const x=as(d,'mt_driver_pnl',{p_start:e[0].day,p_end:e[0].day}).test.earnings;return [x.orders,x.driver_cents,x.tip_cents]}),want=DRIVERS.map(d=>SHOPS.filter(s=>s.driver===d)).map(k=>[k.length,k.length*1050,k.reduce((sum,s)=>sum+s.tip,0)]);assert.deepEqual(own(),want);
 for(const s of SHOPS){try{act(s.driver,s.order,'handed_off',s.at||1)}catch{}}assert.deepEqual(own(),want);
 // The page's day view and per shop lines agree with the ledger, and drivers cannot call the helpers.
 for(const [i,d] of DRIVERS.entries()){assert.equal(as(d,'mt_driver_operations',{p_day:e[0].day}).test_earnings.tip_cents,want[i][2]);const p=as(d,'mt_driver_pnl',{p_start:e[0].day,p_end:e[0].day});assert.deepEqual([p.merchants,p.earnings.orders,p.earnings.driver_cents,p.earnings.tip_cents],[[],0,0,0],'test deliveries are never real pay')}
 assert.equal(sql(`select bool_or(has_function_privilege(r,f,'execute')) from unnest(array['anon','authenticated','service_role']) r,unnest(array['mt_private.hoc_driver_tip_left(uuid)','mt_private.hoc_driver_tip_owed(uuid)']) f`),'f');
});
await proof('mileage and driving time belong to one driver and cannot be read or removed by another',async()=>{
 const day=sql(`select (now() at time zone 'America/Indiana/Indianapolis')::date`),id=uuid();as(d1,'mt_driver_log_mileage',{p_id:id,p_day:day,p_start:1000,p_end:1200,p_mode:'test'});as(d2,'mt_driver_void_mileage',{p_id:id});
 const miles=d=>as(d,'mt_driver_pnl',{p_start:day,p_end:day}).test.miles_tenths;assert.equal(as(d1,'mt_driver_pnl',{p_start:day,p_end:day}).miles_tenths,0);assert.deepEqual([miles(d2),miles(d3)],[0,0]);assert.ok(miles(d1)>=200);assert.throws(()=>as(d1,'mt_driver_log_mileage',{p_id:uuid(),p_day:day,p_start:1100,p_end:1300}),/overlap/);
});
await proof('settlement evidence built from these records matches the ledger',async()=>{
 const out=reconcileSettlementBatch(SHOPS.map(s=>{const d=row(s.order),c={orderId:s.order,merchantId:s.slug,currency:'USD'},f={driverFeeCents:d.driver_fee_cents,tipCents:s.attempt.tip_cents,hocFeeCents:d.hoc_fee_cents};
  return {...c,quote:{currency:'USD',version:d.price_version,...f},collection:{...c,...f,quoteVersion:d.price_version,evidenceId:d.payment_attempt_id,adapter:'stripe_direct',status:'verified_paid'},delivery:{...c,driverId:s.driver,evidenceId:'handoff-'+s.order,status:'completed'},receipts:[{...c,allocationId:'fee-'+d.payment_attempt_id,evidenceId:s.pi.latest_charge.application_fee,status:'verified',kind:'stripe_fee_credit',cents:s.pi.application_fee_amount}]}}));
 for(const r of out){const s=at(r.merchantId),b=books(s.order);assert.deepEqual([r.status,r.driverFeePayableCents,r.tipPayableCents,r.earnedPlatformFeeCents,r.unremittedAllocationCents,r.postingEligible],['completed',0-b.driver_payable,0-(b.driver_tip_payable??0),0-b.hoc_fee_revenue,0,false])}
});
await proof('draft driver type rules give the same money as the real ledger, once, for the final driver',async()=>{
 for(const s of SHOPS){const q=JSON.parse(sql(`select to_jsonb(q) from mt_private.hoc_pay_quotes q where order_id='${s.order}'`)),id={orderId:s.order,merchantId:s.slug,quoteVersion:'v2'},refunds={...id,tipRefundedCents:0,otherRefundedCents:0,feeReturnedCents:0,remittanceReturnedCents:0};
  const t=freezeTerms({...id,policy:sql(`select dispatch_mode from mt_private.hoc_merchants where slug='${s.slug}'`),productClass:'ordinary',itemCents:q.food_cents,taxCents:q.tax_cents,deliveryCents:q.driver_fee_cents,tipCents:q.tip_cents,platformFeeCents:q.hoc_fee_cents});let h=[];
  for(let attempt=1;attempt<=(s.at||1);attempt++)h=recordFulfillment(t,h,{attempt,mode:'HOC_DRIVER',now:attempt,paidVerified:true,refunds});
  const r=settle(t,h,{...id,status:'completed',attempt:s.at||1,driverId:s.driver,driverMerchantId:null,evidenceId:'handoff-'+s.order,completedAt:99},{existing:null,refunds}),b=books(s.order);
  assert.deepEqual([r.hocPlatformCents,r.hocDriverFeeCents,r.hocDriverTipCents],[-b.hoc_fee_revenue,-b.driver_payable,0-(b.driver_tip_payable??0)]);assert.equal(t.totalCents,s.pi.amount);assert.equal(t.totalCents-s.pi.application_fee_amount,r.merchantItemCents+r.merchantTaxCents,'every item and tax cent stays on the merchant account, before processing fees');
  // Proposed pilot defaults against the same real records.
  assert.deepEqual(routeBlocks(t.policy,{merchantId:s.slug,today:'2027-01'}),[],'every pilot merchant is on the January route');
  for(const cause of ['items','delivery','platform','unknown'])assert.equal(refundAfterDelivery(t,r,{refundCents:t.totalCents,alreadyRefundedCents:0,feeAlreadyReturnedCents:0,cause,causeEvidenceId:'case-1'}).driverKeepsCents,-b.driver_payable-(b.driver_tip_payable??0),'a refund never touches what the ledger owes the driver');}
});
await proof('tip refund at one merchant leaves the other four untouched',async()=>{
 const s=SHOPS[2],before=SHOPS.filter(x=>x!==s).map(x=>books(x.order));const r=await flow.refundTip(await store('hoc_pay_find',{p_account:s.account,p_intent:s.pi.id}));assert.deepEqual([r.refunded_cents,r.fee_refunded_cents,r.tip_refunded_cents],[500,0,500]);
 assert.equal(books(s.order).driver_tip_payable,-500,'a delivered tip is still owed');{const day=sql(`select day from mt_private.driver_earnings where order_id=${lit(s.order)}`);assert.equal(as(s.driver,'mt_driver_pnl',{p_start:day,p_end:day}).test.earnings.tip_cents,SHOPS.filter(x=>x.driver===s.driver).reduce((t,x)=>t+x.tip,0),'the driver still sees it')}assert.deepEqual(SHOPS.filter(x=>x!==s).map(x=>books(x.order)),before);assert.equal(sim.made('refund').length,1);
});
await proof('a merchant that disconnects can come back; the other four never notice',async()=>{
 const s=SHOPS[1];await store('hoc_pay_unbind_account',{p_account:s.account});assert.equal((await quote(s.slug)).status,422);for(const o of SHOPS.filter(x=>x!==s))assert.equal((await quote(o.slug)).status,200);
 await assert.rejects(store('hoc_pay_bind_merchant',{p_actor:SHOPS[2].staff,p_merchant:SHOPS[2].slug,p_platform:sim.PLATFORM,p_account:s.account}));await store('hoc_pay_bind_merchant',{p_actor:s.staff,p_merchant:s.slug,p_platform:sim.PLATFORM,p_account:s.account});assert.equal((await quote(s.slug)).status,200);
 assert.ok(await store('hoc_pay_find',{p_account:s.account,p_intent:s.pi.id}),'earlier payment still found');
});
await proof('weekly scorecard: sandbox orders are never counted as real ones',async()=>{
 const t=week(true),r=week();assert.deepEqual(['paid_orders','hoc_fee_charged_cents','hoc_fee_earned_cents','delivered_of_paid','driver_fee_earned_cents'].map(k=>grew(before.test,t,k)),[5,500,500,5,5250]);assert.equal(grew(before.test,t,'customer_refunds_cents'),500);assert.equal(grew(before.test,t,'hoc_refunds_cents'),500);
 for(const k of ['paid_orders','hoc_fee_earned_cents','delivered_of_paid'])assert.equal(grew(before.real,r,k),0,k);assert.equal(t.hoc_processing_cents,null);for(const s of SHOPS)assert.ok(t.merchants.find(m=>m.merchant_id===s.slug).paid_orders>=1);
});
await proof('weekly scorecard: a register paid order is real, and the owner share is exact',async()=>{
 const s=SHOPS[0],now=week(),request=uuid(),placed=sql(`set role service_role;select public.mt_place_delivery(jsonb_build_object('request_id','${request}','customer_name','Sample Guest','customer_phone','+18125550188','subtotal_cents',3000,'pickup_time',now(),'order_items',jsonb_build_array(jsonb_build_object('id','test','name','Sample food','qty',1))),jsonb_build_object('address','12 Fictional Street','city','Columbus','state','IN','zip','47201','distance_meters',4000,'driver_fee_cents',666,'hoc_fee_cents',100));reset role;select id from public.mi_tierra_orders where request_id='${request}'`).split('\n').at(-1);
 assert.equal(grew(now,week(),'paid_orders'),0,'an unpaid order is not counted');for(const k of [1,2])as(s.staff,'hoc_payment_action',{p_id:placed,p_action:'confirm',p_provider:'other-pos',p_reference:'SAMPLE-REGISTER-1',p_total_cents:3976,p_delivery_cents:766});
 let w=week();assert.deepEqual(['paid_orders','hoc_fee_charged_cents','still_open','delivered_of_paid','refunds_not_tracked_orders'].map(k=>grew(now,w,k)),[1,100,1,0,1],'confirming twice counts once');
 act(s.staff,placed,'accepted',0);act(s.staff,placed,'ready',0);act(s.staff,placed,'assigned',0);as(d2,'mt_driver_offer',{p_id:placed,p_attempt:1,p_accept:true});act(d2,placed,'picked_up',1);act(d2,placed,'handed_off',1);
 w=week();assert.deepEqual(['still_open','delivered_of_paid','hoc_fee_earned_cents'].map(k=>grew(now,w,k)),[0,1,100]);assert.equal(scorecard(w).ownerShare,null,'unknown until the owner is marked');
 sql(`insert into mt_private.hoc_driver_codes values('${d1}','01',true),('${d2}','02',false),('${d3}','03',false)`);assert.throws(()=>sql(`update mt_private.hoc_driver_codes set is_owner=true where code='02'`),/one_owner/);
 const t=week(true),mine=t.drivers.find(d=>d.code==='01');assert.equal(mine.deliveries,SHOPS.filter(x=>x.driver===d1).length);assert.equal(mine.minutes,null,'no hours entered is not zero hours');
 as(d1,'mt_driver_set_minutes',{p_day:sql(`select (now() at time zone 'America/Indiana/Indianapolis')::date`),p_minutes:90,p_mode:'test'});assert.equal(week(true).drivers.find(d=>d.code==='01').minutes,90);
 const out=scorecard(week());assert.ok(out.missing.some(m=>/refund/.test(m))&&out.missing.some(m=>/Processing/.test(m)));assert.equal(milestone([out]).met,false);
 sql(`delete from public.mi_tierra_orders where id='${placed}'`);assert.equal(week().paid_orders,w.paid_orders,'the 30 day customer cleanup does not erase the count');
});
await proof('weekly scorecard: operator only, whole weeks only, no names or addresses',async()=>{
 for(const who of [d1,SHOPS[1].staff,buyer])assert.throws(()=>as(who,'hoc_weekly_scorecard',{p_monday:monday,p_sandbox:false}),/operator/i);assert.throws(()=>call('anon','','hoc_weekly_scorecard',{p_monday:monday,p_sandbox:false}),/permission denied/);
 for(const d of [null,'2027-01-05','2099-01-05'])assert.throws(()=>as(operator,'hoc_weekly_scorecard',{p_monday:d,p_sandbox:false}),/Monday/);
 assert.doesNotMatch(JSON.stringify([week(),week(true)]),/example\.test|Sample|Fictional|812555|[0-9a-f]{8}-[0-9a-f]{4}-/);
});
await proof('gates stay shut: scheduled tier, merchant drivers, dispatch modes and switches',async()=>{
 const posts=sim.count('/payment_intents');for(const [m,k] of [[12071,'scheduled'],[16093,'scheduled'],[16094,'too_far']]){meters=m;for(const s of SHOPS)assert.equal((await quote(s.slug)).kind,k)}assert.equal(sim.count('/payment_intents'),posts);
 assert.equal(sql(`select (select enabled from mt_private.hoc_schedule_config)||' '||(select scheduled_enabled from mt_private.hoc_pay_gate)||' '||(select bool_and(dispatch_mode='HOC_POOL') from mt_private.hoc_merchants)||' '||(select count(*) from mt_private.hoc_merchant_driver_membership)`),'false false true 0');
 for(const q of [`update mt_private.hoc_merchants set dispatch_mode='MERCHANT_IN_HOUSE' where slug='mi-tierra'`,`update mt_private.hoc_pay_gate set scheduled_enabled=true`])assert.throws(()=>sql(q),/check constraint/);
 meters=7644;const {quote:q}=await quote('apna-kitchen');sql(`update mt_private.hoc_merchants set intake_enabled=false where slug='apna-kitchen'`);assert.equal((await api({action:'checkout',quoteId:q.quote_id,tipCents:0,totalCents:q.total_cents})).kind,'expired','switch turned off between price and checkout');
});
