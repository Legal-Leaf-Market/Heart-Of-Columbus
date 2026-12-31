// Disposable database only, called by run.sh with the same psql command. Real SQL
// functions, simulated provider, invented people. No network.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHmac} from 'node:crypto';
import {makeStripeSandbox,verifyStripeSandboxEvent} from '../../netlify/lib/hoc-pay.mjs';
import {makePayFlow} from '../../netlify/lib/hoc-pay-flow.mjs';
import {handlePay} from '../../netlify/functions/hoc-pay.mjs';
import {handlePayWebhook} from '../../netlify/functions/hoc-pay-webhook.mjs';
import {ON_DEMAND_METERS,MAX_METERS,driverFeeCents} from '../../app/delivery-pricing.mjs';
import {stripeSimulator} from '../fixtures/stripe-simulator.mjs';
const [cmd,...base]=process.argv.slice(2);
const sql=text=>{const r=spawnSync(cmd,[...base,'-v','ON_ERROR_STOP=1','-qAt'],{input:text,encoding:'utf8'});if(r.status)throw new Error(r.stderr.trim());return r.stdout.trim()};
const lit=v=>v===null||v===undefined?'null':typeof v==='number'||typeof v==='boolean'?String(v):`'${(typeof v==='object'?JSON.stringify(v):String(v)).replaceAll("'","''")}'`;
const store=async(name,args)=>{assert.match(name,/^hoc_pay_[a-z_]+$/);const out=sql(`set role service_role;select to_jsonb(public.${name}(${Object.entries(args).map(([k,v])=>`${k}=>${lit(v)}`).join(',')}));`);return out?JSON.parse(out):null};
const ACCOUNT='acct_flowtest1',user='00000000-0000-4000-8000-0000000000b1',other='00000000-0000-4000-8000-0000000000b2',staff='00000000-0000-4000-8000-000000000001',webhookSecret='whsec_simulated_only';
sql(`update mt_private.hoc_pay_gate set sandbox_enabled=true;update mt_private.hoc_pay_accounts set revoked_at=now() where revoked_at is null;
insert into auth.users values('${user}','flow@example.test',now()),('${other}','flow2@example.test',now());set role service_role;select public.hoc_pay_bind_merchant('${staff}','mi-tierra','acct_platform1','${ACCOUNT}');`);
let n=0;const uuid=()=>`70000000-0000-4000-8000-${String(++n).padStart(12,'0')}`;
const order=()=>{const r=uuid(),id=sql(`set role service_role;do $$begin perform public.mt_place_delivery(jsonb_build_object('request_id','${r}','customer_name','Sample guest','customer_phone','+1812556${String(n).padStart(4,'0')}','subtotal_cents',3000,'pickup_time',now(),'order_items',jsonb_build_array(jsonb_build_object('id','test','name','Sample food','qty',1))),'{"address":"12 Fictional Street","city":"Columbus","state":"IN","zip":"47201","distance_meters":6035,"driver_fee_cents":750,"hoc_fee_cents":100}');end$$;select id from public.mi_tierra_orders where request_id='${r}'`);
 sql(`set role service_role;select public.hoc_pay_quote('${user}','${id}',210);`);return id};
const status=id=>sql(`select payment_status from public.mi_tierra_deliveries where order_id='${id}'`);
const attempts=id=>JSON.parse(sql(`select coalesce(jsonb_agg(to_jsonb(a) order by created_at),'[]') from mt_private.hoc_pay_attempts a where order_id='${id}'`));
const age=(id,h)=>sql(`alter table mt_private.hoc_pay_attempts disable trigger hoc_pay_attempt_guard;update mt_private.hoc_pay_attempts set started_at=started_at-interval '${h} hours' where order_id='${id}' and state<>'canceled';alter table mt_private.hoc_pay_attempts enable trigger hoc_pay_attempt_guard;`);
const kind=k=>e=>{assert.equal(e.kind,k,e.message);assert.doesNotMatch(e.message+JSON.stringify(e),/secret/i);return true};
const sim=stripeSimulator(),stripe=makeStripeSandbox({secretKey:'rk_test_simulated',platformAccountId:sim.PLATFORM,fetchImpl:sim.fetchImpl}),flow=makePayFlow({store,stripe});
let evt=0;const notify=(type,intentId,{account=ACCOUNT,id=`evt_flow${String(++evt).padStart(6,'0')}`}={})=>{const object=type.startsWith('payment_intent.')?{id:intentId}:{id:'ch_notice0001',payment_intent:intentId};
 const rawBody=JSON.stringify({id,type,account,livemode:false,data:{object}}),t=Math.floor(Date.now()/1000);return flow.handleEvent(verifyStripeSandboxEvent({rawBody,signature:`t=${t},v1=${createHmac('sha256',webhookSecret).update(t+'.'+rawBody).digest('hex')}`,webhookSecret,platformAccountId:sim.PLATFORM}))};
const card=async()=>{const consentId=uuid(),s=await flow.startCard({userId:user,consentId,termsVersion:'sandbox-1'});sim.saveCard(s.setupIntentId);await flow.finishCard({userId:user,consentId});return consentId};
const proof=async(name,fn)=>{try{await fn();console.log('PASS flow: '+name)}catch(e){console.log('FAIL flow: '+name);throw e}};
const pay=(orderId,consentId,totalCents=4060)=>flow.pay({userId:user,orderId,consentId,totalCents}),check=orderId=>flow.check({userId:user,orderId});
let c;
await proof('card is usable only after a verified setup',async()=>{
 const consentId=uuid(),s=await flow.startCard({userId:user,consentId,termsVersion:'sandbox-1'});await assert.rejects(flow.finishCard({userId:user,consentId}),kind('mismatch'));
 await assert.rejects(pay(order(),consentId),/not usable/);await assert.rejects(flow.finishCard({userId:other,consentId}),/unavailable/i);
 sim.saveCard(s.setupIntentId);await flow.finishCard({userId:user,consentId});await flow.finishCard({userId:user,consentId});c=consentId;
 assert.equal(sim.made('customer').length,1);
});
await proof('paid, confirmed by a signed notice, and replay safe',async()=>{
 const o=order(),p=await pay(o,c);assert.equal(p.accountId,ACCOUNT);assert.equal(status(o),'awaiting');
 const again=await pay(o,c);assert.equal(again.attemptId,p.attemptId);const [a]=attempts(o);
 sim.confirm(a.intent_ref);assert.equal((await notify('payment_intent.succeeded',a.intent_ref,{id:'evt_replayed01'})).outcome,'applied');assert.equal(status(o),'confirmed');
 assert.equal((await notify('payment_intent.succeeded',a.intent_ref,{id:'evt_replayed01'})).outcome,'duplicate');await notify('payment_intent.succeeded',a.intent_ref);
 assert.equal(sql(`select count(*) from mt_private.hoc_pay_journals where order_id='${o}'`),'1');await assert.rejects(pay(o,c));
});
await proof('lost answer after the provider worked reuses the same payment',async()=>{
 const o=order(),before=sim.made('payment_intent').length;sim.fault('POST','/payment_intents',{when:'after'});await assert.rejects(pay(o,c),kind('ambiguous'));
 await pay(o,c);assert.equal(sim.made('payment_intent').length,before+1);
});
await proof('lost answer, then more than a day: parked, reconciled, never charged twice',async()=>{
 const o=order(),before=sim.made('payment_intent').length;sim.fault('POST','/payment_intents',{when:'after'});await assert.rejects(pay(o,c),kind('ambiguous'));
 age(o,25);sim.advance(25*36e5);const posts=sim.count('/payment_intents');await assert.rejects(pay(o,c),kind('review'));await assert.rejects(pay(o,c));
 assert.equal(sim.count('/payment_intents'),posts,'no provider request while parked');const [a]=attempts(o);
 await flow.reconcile(await store('hoc_pay_request_cancel',{p_user:user,p_attempt:a.id}));
 assert.equal(attempts(o)[0].state,'canceled');assert.equal(sim.made('payment_intent').find(p=>p.metadata.hoc_attempt_id===a.id).status,'canceled');
 await pay(o,c);assert.equal(sim.made('payment_intent').length,before+2);assert.equal(sim.made('payment_intent').filter(p=>p.metadata.hoc_order_id===o&&p.status!=='canceled').length,1);
});
await proof('declined card: old payment is canceled before another attempt',async()=>{
 const o=order(),p=await pay(o,c),[a]=attempts(o);sim.confirm(a.intent_ref,{decline:true});assert.equal((await notify('payment_intent.payment_failed',a.intent_ref)).outcome,'ignored');assert.equal(status(o),'awaiting');
 const second=await card();await assert.rejects(pay(o,second),/earlier payment/);await flow.cancel({userId:user,attemptId:p.attemptId});await pay(o,second);
 assert.deepEqual(attempts(o).map(x=>x.state),['canceled','intent_ready']);
});
await proof('checkout status comes from the provider, and the shown total must match',async()=>{
 const o=order();await assert.rejects(pay(o,c,4059),kind('changed'));assert.equal(sim.made('payment_intent').filter(p=>p.metadata.hoc_order_id===o).length,0);assert.equal((await check(o)).status,'none');
 await pay(o,c);assert.equal((await check(o)).status,'unfinished');assert.equal((await flow.check({userId:other,orderId:o})).status,'none');
 const [,a]=attempts(o);sim.confirm(a.intent_ref,{decline:true});assert.equal((await check(o)).status,'declined');assert.equal(attempts(o)[1].state,'canceled');
 await pay(o,c);sim.confirm(attempts(o)[2].intent_ref);assert.equal((await check(o)).status,'paid');assert.equal(status(o),'confirmed');assert.equal((await check(o)).status,'paid');
});
// The endpoint itself, with these database functions behind it.
const ENV={HOC_PAY_SANDBOX_ENABLED:'true',MT_SUPABASE_URL:'https://records.example.test',MT_SUPABASE_ANON_KEY:'anon',MT_SUPABASE_SERVICE_KEY:'service',HOC_PAY_STRIPE_TEST_KEY:'rk_test_simulated',HOC_PAY_STRIPE_TEST_PUBLISHABLE_KEY:'pk_test_simulated',HOC_PAY_STRIPE_PLATFORM:sim.PLATFORM,HOC_PAY_STRIPE_TEST_WEBHOOK_SECRET:webhookSecret,MT_GOOGLE_ROUTES_KEY:'simulated'},env=k=>ENV[k];
let meters=7644,routes=0;
const net=async(url,o)=>{const u=new URL(url);if(u.host==='routes.googleapis.com'){routes++;return Response.json(meters===null?{}:{routes:[{distanceMeters:meters}],geocodingResults:{destination:{}}})}if(u.origin!==ENV.MT_SUPABASE_URL)return sim.fetchImpl(url,o);
 if(u.pathname==='/auth/v1/user'){const id={'Bearer mine':user,'Bearer theirs':other}[o.headers.authorization];return id?Response.json({id,email_confirmed_at:'2026-01-01'}):Response.json({},{status:401})}
 assert.equal(o.headers.apikey,'service');try{const v=await store(u.pathname.split('/').pop(),JSON.parse(o.body));return v===null?new Response(null,{status:204}):Response.json(v)}catch{return Response.json({message:'SECRET database text'},{status:400})}};
const api=async(body,who='mine')=>{const r=await handlePay(new Request('https://hoc.example.test/api/hoc-pay',{method:'POST',headers:{origin:'https://hoc.example.test','content-type':'application/json',authorization:'Bearer '+who},body:JSON.stringify(body)}),{env,fetchImpl:net}),t=await r.text();assert.doesNotMatch(t,/SECRET|_test_|acct_platform/);return {status:r.status,...JSON.parse(t)}};
await proof('endpoint: consent, exact amount, bank step and result',async()=>{
 const consentId=uuid(),start={action:'card_start',consentId,termsVersion:'sandbox-1'};
 assert.equal((await api(start)).status,400);assert.equal((await api({...start,agreed:true,termsVersion:'old'})).status,422);
 assert.ok((await api({...start,agreed:true})).clientSecret);assert.equal((await api({action:'card_finish',consentId})).kind,'mismatch');
 sim.saveCard(sim.made('setup_intent').at(-1).id);assert.equal((await api({action:'card_finish',consentId},'theirs')).status,422);assert.equal((await api({action:'card_finish',consentId})).saved,true);
 const o=order(),body={action:'pay',orderId:o,consentId,totalCents:4060};
 assert.equal((await api({...body,totalCents:1})).kind,'changed');assert.equal((await api(body,'theirs')).status,422);assert.equal((await api(body,'nobody')).status,401);
 const p=await api({...body,userId:other,accountId:'acct_attacker1',amount:1});assert.deepEqual([p.status,p.accountId],['requires_confirmation',ACCOUNT]);
 const a=attempts(o).at(-1);assert.equal(a.user_id,user);const pi=sim.made('payment_intent').at(-1);assert.deepEqual([pi.amount,pi.application_fee_amount],[4060,850]);
 sim.challenge(a.intent_ref);assert.equal((await api({action:'check',orderId:o})).status,'unfinished');assert.equal(status(o),'awaiting');
 assert.equal((await api(body)).status,'requires_action');assert.equal(attempts(o).filter(x=>x.state!=='canceled').length,1);
 assert.equal((await api({action:'cancel',attemptId:a.id},'theirs')).status,422);sim.confirm(a.intent_ref);
 assert.equal((await api({action:'check',orderId:o},'theirs')).status,'none');assert.equal((await api({action:'check',orderId:o})).status,'paid');assert.equal(status(o),'confirmed');assert.equal((await api(body)).status,422);
 assert.equal((await api({action:'card_remove',consentId})).removed,true);assert.equal((await api({...body,orderId:order()})).status,422);
});
await proof('endpoint: signed notices only, and failures ask for redelivery',async()=>{
 const o=order();await pay(o,c);const [a]=attempts(o);sim.confirm(a.intent_ref);
 const send=(secret,id)=>{const rawBody=JSON.stringify({id,type:'payment_intent.succeeded',account:ACCOUNT,livemode:false,data:{object:{id:a.intent_ref}}}),t=Math.floor(Date.now()/1000);return handlePayWebhook(new Request('https://hoc.example.test/api/hoc-pay-webhook',{method:'POST',headers:{'stripe-signature':`t=${t},v1=${createHmac('sha256',secret).update(t+'.'+rawBody).digest('hex')}`},body:rawBody}),{env,fetchImpl:net})};
 assert.equal((await send('whsec_not_the_secret','evt_endpoint01')).status,400);assert.equal(status(o),'awaiting');
 sim.fault('GET','/payment_intents/'+a.intent_ref,{status:500});assert.equal((await send(webhookSecret,'evt_endpoint02')).status,503);assert.equal(status(o),'awaiting');
 assert.equal((await send(webhookSecret,'evt_endpoint02')).status,200);assert.equal(status(o),'confirmed');
});
await proof('price rule is the same in both languages at every meter',async()=>{
 const db=JSON.parse(sql(`select json_agg(mt_private.hoc_driver_fee_v2(m) order by m) from generate_series(0,${MAX_METERS}+1) m`));assert.equal(db.length,MAX_METERS+2);db.forEach((c,m)=>assert.equal(driverFeeCents(m),c,'meter '+m));
 for(let m=1;m<=MAX_METERS;m++)assert.ok(db[m]>=db[m-1]&&(m>ON_DEMAND_METERS||db[m]-db[m-1]<=1),'smooth at '+m);
});
const place=uuid();sql(`insert into mt_private.hoc_pay_addresses(id,user_id,label,address,city,zip,notes) values('${place}','${user}','Home','12 Fictional Street','Columbus','47201','Side door')`);
sql(`update mt_private.hoc_merchants set intake_enabled=false where slug='mi-tierra'`);assert.equal((await api({action:'quote',quoteId:uuid(),merchant:'mi-tierra',addressId:place,cart:'sample-small'})).status,422,'no price while the merchant is not taking orders');sql(`update mt_private.hoc_merchants set intake_enabled=true where slug='mi-tierra'`);
const ask=(x={},who)=>api({action:'quote',quoteId:uuid(),merchant:'mi-tierra',addressId:place,cart:'sample-small',...x},who),buy=(q,tipCents,totalCents=q.total_cents+tipCents,who)=>api({action:'checkout',quoteId:q.quote_id,tipCents,totalCents},who);
await proof('delivery price: server distance only, limits closed, someone else refused',async()=>{
 meters=7644;const r=await ask({meters:1,subtotalCents:1,driverFeeCents:0});assert.deepEqual([r.quote.food_cents,r.quote.tax_cents,r.quote.driver_fee_cents,r.quote.hoc_fee_cents,r.quote.total_cents,r.quote.distance_meters],[3000,210,1050,100,4360,7644]);
 for(const [m,k] of [[12071,'scheduled'],[16093,'scheduled'],[16094,'too_far'],[null,'distance'],[7644.5,'distance']]){meters=m;const x=await ask();assert.equal(x.kind,k);if(k==='too_far')assert.match(x.error,/Private Line Courier/)}
 meters=12070;assert.equal((await ask()).quote.driver_fee_cents,1500);const asked=routes;assert.equal((await ask({},'theirs')).status,422);assert.equal((await ask({merchant:'cookie-paradise'})).status,422);assert.equal((await ask({cart:'real-menu'})).status,400);assert.equal(routes,asked,'no route request for a refused caller');
 await assert.rejects(store('hoc_pay_price',{p_user:user,p_quote:uuid(),p_merchant:'mi-tierra',p_address:place,p_pickup_address:'Mi Tierra, 1461 Central Ave, Columbus, IN 47201',p_cart:'sample-small',p_items:[{}],p_subtotal_cents:6000,p_tax_cents:0,p_meters:13000}),/closed/);
 assert.throws(()=>sql(`update mt_private.hoc_pay_delivery_quotes set driver_fee_cents=600`),/immutable|permanent|change/i);
});
let tipped;
await proof('checkout: one order per price, exact total, expiry and tip rules',async()=>{
 meters=7644;const {quote:q}=await ask();assert.equal((await buy(q,500)).kind,'profile');sql(`insert into mt_private.hoc_pay_profiles(user_id,name,phone) values('${user}','Sample Guest','+18125550177')`);
 assert.equal((await buy(q,500,4360)).kind,'changed');assert.equal((await buy(q,20001)).status,400);assert.equal((await buy(q,-1,4359)).status,400);assert.equal((await buy(q,500,4860,'theirs')).status,422);
 const [a,b]=await Promise.all([buy(q,500),buy(q,500)]);assert.equal(a.orderId,b.orderId);assert.equal(a.totalCents,4860);assert.equal((await buy(q,0)).kind,'ordered');tipped=a.orderId;
 assert.equal(sql(`select price_version||' '||distance_meters||' '||driver_fee_cents||' '||payment_status from public.mi_tierra_deliveries where order_id='${tipped}'`),'v2 7644 1050 awaiting');
 const {quote:old}=await ask();sql(`alter table mt_private.hoc_pay_delivery_quotes disable trigger hoc_pay_delivery_quotes_permanent;update mt_private.hoc_pay_delivery_quotes set expires_at=now() where id='${old.quote_id}';alter table mt_private.hoc_pay_delivery_quotes enable trigger hoc_pay_delivery_quotes_permanent`);assert.equal((await buy(old,0)).kind,'expired');
});
const books=o=>JSON.parse(sql(`select coalesce(jsonb_object_agg(account,cents),'{}') from (select account,sum(cents) cents from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where j.order_id='${o}' group by 1 having sum(cents)<>0) x`));
await proof('tip is collected with the fees, booked apart and refunded alone',async()=>{
 const p=await api({action:'pay',orderId:tipped,consentId:c,totalCents:4860});assert.equal(p.status,'requires_confirmation');const pi=sim.made('payment_intent').at(-1);assert.deepEqual([pi.amount,pi.application_fee_amount,pi.metadata.hoc_tip_cents],[4860,1650,'500']);
 sim.confirm(pi.id);assert.equal((await api({action:'check',orderId:tipped})).status,'paid');assert.deepEqual(books(tipped),{processor_balance:1650,deferred_delivery:-1150,deferred_tip:-500});
 assert.equal(sql(`select payment_total_cents||' '||payment_delivery_cents from public.mi_tierra_deliveries where order_id='${tipped}'`),'4860 1150');
 const a=await store('hoc_pay_find',{p_account:ACCOUNT,p_intent:pi.id});sim.fault('POST','/application_fees/'+pi.latest_charge.application_fee+'/refunds',{when:'before'});await assert.rejects(flow.refundTip(a),kind('ambiguous'));
 sim.advance(48*36e5);const r=await flow.refundTip(a);assert.deepEqual([r.refunded_cents,r.fee_refunded_cents,r.tip_refunded_cents,r.hold],[500,0,500,'partial_refund']);await flow.refundTip(a);
 assert.equal(sim.made('refund').length,1);assert.equal(sim.made('fee_refund').length,1);assert.deepEqual(books(tipped),{processor_balance:1150,deferred_delivery:-1150});
});
await proof('unlabeled fee refund takes delivery fees first and the tip last',async()=>{
 meters=3218;const {quote:q}=await ask(),{orderId:o}=await buy(q,300);await api({action:'pay',orderId:o,consentId:c,totalCents:4210});const pi=sim.made('payment_intent').at(-1);sim.confirm(pi.id);await api({action:'check',orderId:o});
 const a=await store('hoc_pay_find',{p_account:ACCOUNT,p_intent:pi.id});sim.refund(pi.id,700,700);let r=await flow.sync(a);assert.deepEqual([r.fee_refunded_cents,r.tip_refunded_cents],[700,0]);sim.refund(pi.id,100,100);r=await flow.sync(a);assert.deepEqual([r.fee_refunded_cents,r.tip_refunded_cents],[700,100]);assert.deepEqual(books(o),{processor_balance:200,deferred_tip:-200});
});
await proof('delivered: the driver is owed the fee and the tip, HOC only its dollar',async()=>{
 meters=3218;const {quote:q}=await ask(),{orderId:o}=await buy(q,300);await api({action:'pay',orderId:o,consentId:c,totalCents:4210});const pi=sim.made('payment_intent').at(-1);sim.confirm(pi.id);await api({action:'check',orderId:o});
 sql(`insert into mt_private.driver_earnings(order_id,driver_id,day,delivered_at,driver_cents,hoc_cents,merchant_id) values('${o}','00000000-0000-4000-8000-000000000004',current_date,now(),600,100,'mi-tierra')`);
 assert.deepEqual(books(o),{processor_balance:1000,driver_payable:-600,hoc_fee_revenue:-100,driver_tip_payable:-300});
 sim.refund(pi.id,4210,1000);await flow.sync(await store('hoc_pay_find',{p_account:ACCOUNT,p_intent:pi.id}));const b=books(o);assert.deepEqual([b.driver_payable,b.driver_tip_payable,b.fee_refund_cost,b.tip_refund_cost],[-600,-300,700,300]);
 sql(`delete from mt_private.driver_earnings where order_id='${o}'`);
});
await proof('removing a card cancels its open payment and detaches it',async()=>{
 const mine=await card(),o=order();await pay(o,mine);const [a]=attempts(o);assert.deepEqual((await flow.removeCard({userId:user,consentId:mine})).pending,[]);
 assert.equal(attempts(o)[0].state,'canceled');assert.throws(()=>sim.confirm(a.intent_ref));await assert.rejects(pay(o,mine));
});
await proof('card removed too late: money is recorded and held, food is not released',async()=>{
 const mine=await card(),o=order();await pay(o,mine);const [a]=attempts(o);sim.confirm(a.intent_ref);await flow.removeCard({userId:user,consentId:mine});
 assert.equal(attempts(o)[0].hold,'refund_due');assert.equal(status(o),'awaiting');
});
await proof('refund notice before the success notice is recorded and held',async()=>{
 const o=order();await pay(o,c);const [a]=attempts(o);sim.confirm(a.intent_ref);sim.refund(a.intent_ref,4060,850);
 assert.equal((await notify('charge.refunded',a.intent_ref)).outcome,'held');const [b]=attempts(o);assert.deepEqual([b.state,b.hold,b.refunded_cents,b.fee_refunded_cents],['succeeded','refunded',4060,850]);assert.equal(status(o),'awaiting');
 assert.equal(sql(`select coalesce(sum(cents),0) from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where order_id='${o}' and account='processor_balance'`),'0');
});
await proof('partial refund then dispute hold a paid order',async()=>{
 const o=order();await pay(o,c);const [a]=attempts(o);sim.confirm(a.intent_ref);await notify('payment_intent.succeeded',a.intent_ref);
 sim.refund(a.intent_ref,500);await notify('charge.refunded',a.intent_ref);assert.equal(attempts(o)[0].hold,'partial_refund');
 sim.dispute(a.intent_ref,'needs_response');await notify('charge.dispute.created',a.intent_ref);assert.equal(attempts(o)[0].hold,'dispute');
});
await proof('notice for the wrong account or an unknown payment changes nothing',async()=>{
 await assert.rejects(notify('payment_intent.succeeded','pi_stranger01',{account:'acct_stranger1'}),/Unknown payment account/);
 await assert.rejects(notify('payment_intent.succeeded','pi_stranger01'),kind('retry'));
});
await proof('provider notice from the merchant side can disconnect it',async()=>{
 const rawBody={id:'evt_disconnect1',type:'account.application.deauthorized',account:ACCOUNT,connected:true,objectId:'ca_simulated1',intentId:null,bodyHash:'a'.repeat(64)};
 const o=order();await flow.handleEvent(rawBody);await assert.rejects(pay(o,c),/not connected/);
});
await proof('no secret was stored anywhere',async()=>{
 const dump=sql(`select string_agg(x::text,'') from (select to_jsonb(a) x from mt_private.hoc_pay_attempts a union all select to_jsonb(c) from mt_private.hoc_pay_consents c union all select to_jsonb(e) from mt_private.hoc_pay_events e) y`);assert.doesNotMatch(dump,/secret|_test_/);
 assert.ok(sim.calls.every(x=>x.version==='2026-12-16.endive'&&(x.method==='GET'||x.key)));
});
sql('update mt_private.hoc_pay_gate set sandbox_enabled=false');
await proof('endpoint is closed when the database gate is off',async()=>{assert.equal((await api({action:'pay',orderId:uuid(),consentId:c,totalCents:4060})).status,422)});
