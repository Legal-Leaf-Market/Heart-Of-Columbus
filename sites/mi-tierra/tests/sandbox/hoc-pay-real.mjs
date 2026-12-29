// REAL Stripe test mode, real endpoint, disposable database. Never part of CI, never live.
// Usage: HOC_PAY_STRIPE_PLATFORM=acct_x HOC_PAY_TEST_MERCHANT=acct_y [HOC_PAY_TEST_REFUSED=acct_z]
//  HOC_PAY_STRIPE_TEST_KEY=rk_test_x node tests/sandbox/hoc-pay-real.mjs psql ... after run.sh.
// Provider test cards confirmed with the server key stand in for the customer's browser, so
// this does not prove card fields or a completed 3D Secure window.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHmac,randomUUID as uuid} from 'node:crypto';
import {STRIPE_VERSION,makeStripeSandbox} from '../../netlify/lib/hoc-pay.mjs';
import {makePayFlow} from '../../netlify/lib/hoc-pay-flow.mjs';
import {handlePay} from '../../netlify/functions/hoc-pay.mjs';
import {handlePayWebhook} from '../../netlify/functions/hoc-pay-webhook.mjs';
const {HOC_PAY_STRIPE_PLATFORM:PLATFORM,HOC_PAY_TEST_MERCHANT:MERCHANT,HOC_PAY_TEST_REFUSED:REFUSED,HOC_PAY_STRIPE_TEST_KEY:KEY}=process.env;
assert.match(KEY||'',/^rk_test_/);
async function stripe(path,{account,body}={}){
 const r=await fetch('https://api.stripe.com/v1'+path,{method:body?'POST':'GET',headers:{authorization:'Bearer '+KEY,'stripe-version':STRIPE_VERSION,...(account?{'stripe-account':account}:{}),...(body?{'content-type':'application/x-www-form-urlencoded'}:{})},body:body?new URLSearchParams(body):undefined}),d=await r.json();
 if(d.object==='refund')assert.notEqual(d.livemode,true);else if(d.object!=='account'&&!d.error&&d.object!=='list')assert.equal(d.livemode,false,'live response');return d;
}
// A proxy may replace the key, so its prefix proves nothing. The account it opens does.
const me=await stripe('/account');assert.equal(me.id,PLATFORM,'This key does not open the HOC sandbox');
const [cmd,...base]=process.argv.slice(2);
const sql=text=>{const r=spawnSync(cmd,[...base,'-v','ON_ERROR_STOP=1','-qAt'],{input:text,encoding:'utf8'});if(r.status)throw new Error(r.stderr.trim());return r.stdout.trim()};
const lit=v=>v===null||v===undefined?'null':typeof v==='number'||typeof v==='boolean'?String(v):`'${(typeof v==='object'?JSON.stringify(v):String(v)).replaceAll("'","''")}'`;
const store=async(name,args)=>{assert.match(name,/^hoc_pay_[a-z_]+$/);const out=sql(`set role service_role;select to_jsonb(public.${name}(${Object.entries(args).map(([k,v])=>`${k}=>${lit(v)}`).join(',')}));`);return out?JSON.parse(out):null};
const user=uuid(),staff='00000000-0000-4000-8000-000000000001',webhookSecret='whsec_local_proof_only';
const bind=account=>sql(`update mt_private.hoc_pay_accounts set revoked_at=now() where revoked_at is null;set role service_role;select public.hoc_pay_bind_merchant('${staff}','mi-tierra','${PLATFORM}','${account}');`);
sql(`update mt_private.hoc_pay_gate set sandbox_enabled=true;insert into auth.users values('${user}','${user}@example.test',now());`);bind(MERCHANT);
const order=()=>{const r=uuid(),phone='+1812'+(2000000+Math.floor(Math.random()*7999999)),id=sql(`set role service_role;do $$begin perform public.mt_place_delivery(jsonb_build_object('request_id','${r}','customer_name','Sample guest','customer_phone','${phone}','subtotal_cents',3000,'pickup_time',now(),'order_items',jsonb_build_array(jsonb_build_object('id','test','name','Sample item','qty',1))),'{"address":"12 Fictional Street","city":"Columbus","state":"IN","zip":"47201","distance_meters":6035,"driver_fee_cents":750,"hoc_fee_cents":100}');end$$;select id from public.mi_tierra_orders where request_id='${r}'`);
 sql(`set role service_role;select public.hoc_pay_quote('${user}','${id}',210);`);return id};
const status=id=>sql(`select payment_status from public.mi_tierra_deliveries where order_id='${id}'`);
const last=id=>JSON.parse(sql(`select to_jsonb(a) from mt_private.hoc_pay_attempts a where order_id='${id}' order by created_at desc limit 1`));
const ENV={HOC_PAY_SANDBOX_ENABLED:'true',MT_SUPABASE_URL:'https://records.example.test',MT_SUPABASE_ANON_KEY:'anon',MT_SUPABASE_SERVICE_KEY:'service',HOC_PAY_STRIPE_TEST_KEY:KEY,HOC_PAY_STRIPE_TEST_PUBLISHABLE_KEY:'pk_test_notused',HOC_PAY_STRIPE_PLATFORM:PLATFORM,HOC_PAY_STRIPE_TEST_WEBHOOK_SECRET:webhookSecret,MT_GOOGLE_ROUTES_KEY:'simulated'},env=k=>ENV[k];
let dbError='';
// The route service is simulated here; only Stripe is real.
const net=async(url,o)=>{const u=new URL(url);if(u.host==='routes.googleapis.com')return Response.json({routes:[{distanceMeters:7644}]});if(u.origin!==ENV.MT_SUPABASE_URL)return fetch(url,o);if(u.pathname==='/auth/v1/user')return Response.json({id:user,email_confirmed_at:'2026-01-01'});
 try{const v=await store(u.pathname.split('/').pop(),JSON.parse(o.body));return v===null?new Response(null,{status:204}):Response.json(v)}catch(e){dbError=e.message;return Response.json({},{status:400})}};
const api=async body=>{const r=await handlePay(new Request('https://hoc.example.test/api/hoc-pay',{method:'POST',headers:{origin:'https://hoc.example.test','content-type':'application/json',authorization:'Bearer t'},body:JSON.stringify(body)}),{env,fetchImpl:net});return {http:r.status,...await r.json()}};
const adapter=makeStripeSandbox({secretKey:KEY,platformAccountId:PLATFORM}),flow=makePayFlow({store,stripe:adapter});
const settle=async(id,want)=>{let s;for(let i=0;i<10;i++){s=(await api({action:'check',orderId:id})).status;if(s!=='processing'&&s!==undefined)break;await new Promise(r=>setTimeout(r,1000))}assert.equal(s,want,'check '+dbError)};
let failed=0;const proof=async(name,fn)=>{try{await fn();console.log('PASS sandbox: '+name)}catch(e){failed++;console.log('FAIL sandbox: '+name+' | '+e.message.slice(0,500))}};
const saveCard=async testCard=>{const consentId=uuid(),s=await api({action:'card_start',consentId,agreed:true,termsVersion:'sandbox-1'});assert.match(s.clientSecret||'',/^seti_/,JSON.stringify(s)+dbError);
 assert.equal((await api({action:'card_finish',consentId})).kind,'mismatch','unfinished setup must not save');const d=await stripe(`/setup_intents/${s.clientSecret.split('_secret_')[0]}/confirm`,{body:{payment_method:testCard}});assert.equal(d.status,'succeeded',d.error?.message);
 assert.equal((await api({action:'card_finish',consentId})).saved,true,dbError);return consentId};
const confirm=(id,extra={})=>stripe(`/payment_intents/${last(id).intent_ref}/confirm`,{account:MERCHANT,body:{return_url:'https://hoc.example.test/',...extra}});
const pay=(orderId,consentId,totalCents=4060)=>api({action:'pay',orderId,consentId,totalCents});
const notify=async(type,id,object)=>{const rawBody=JSON.stringify({id:'evt_local'+uuid().replaceAll('-',''),type,account:MERCHANT,livemode:false,data:{object}}),t=Math.floor(Date.now()/1000);const r=await handlePayWebhook(new Request('https://hoc.example.test/api/hoc-pay-webhook',{method:'POST',headers:{'stripe-signature':`t=${t},v1=${createHmac('sha256',webhookSecret).update(t+'.'+rawBody).digest('hex')}`},body:rawBody}),{env,fetchImpl:net});return {http:r.status,...await r.json()}};
let card,paid;
await proof('merchant that matches the agreement is ready',async()=>{assert.equal((await adapter.verifyMerchant(MERCHANT)).ready,true)});
if(REFUSED)await proof('merchant with other fee and loss terms is refused',async()=>{await assert.rejects(adapter.verifyMerchant(REFUSED),/responsibilities differ/)});
await proof('card saved with consent, only after the provider confirms it',async()=>{card=await saveCard('pm_card_visa');assert.equal(sql(`select last4||' '||brand from mt_private.hoc_pay_consents where id='${card}'`),'4242 visa')});
await proof('exact split: charge on the merchant account, fee to HOC, order confirmed',async()=>{
 const o=order();assert.equal((await pay(o,card,4059)).kind,'changed');const p=await pay(o,card);assert.deepEqual([p.status,p.accountId],['requires_confirmation',MERCHANT],JSON.stringify(p)+dbError);
 const first=last(o).intent_ref;assert.equal((await pay(o,card)).status,'requires_confirmation');assert.equal(last(o).intent_ref,first,'retry keeps one payment');
 assert.equal((await adapter.findIntent({attempt:await store('hoc_pay_find',{p_account:MERCHANT,p_intent:first})})).intentId,first);assert.equal(status(o),'awaiting');
 assert.equal((await confirm(o)).status,'succeeded');await settle(o,'paid');assert.equal(status(o),'confirmed');paid=o;
 const pi=await stripe(`/payment_intents/${first}?expand[]=latest_charge`,{account:MERCHANT}),fee=await stripe('/application_fees/'+pi.latest_charge.application_fee);
 assert.deepEqual([pi.amount_received,fee.amount,fee.account],[4060,850,MERCHANT]);assert.equal((await stripe('/payment_intents/'+first)).error?.code,'resource_missing','not on the HOC account');
});
let tipped;
await proof('new price and a tip: one charge, fees and tip to HOC, booked apart',async()=>{
 const addressId=uuid();sql(`insert into mt_private.hoc_pay_addresses(id,user_id,label,address,city,zip) values('${addressId}','${user}','Home','12 Fictional Street','Columbus','47201');insert into mt_private.hoc_pay_profiles(user_id,name,phone) values('${user}','Sample Guest','+18125550177')`);
 const {quote:q}=await api({action:'quote',quoteId:uuid(),merchant:'mi-tierra',addressId,cart:'sample-small'});assert.equal(q?.driver_fee_cents,1050,dbError);const {orderId:o}=await api({action:'checkout',quoteId:q.quote_id,tipCents:500,totalCents:4860});assert.ok(o,dbError);
 await pay(o,card,4860);assert.equal((await confirm(o)).status,'succeeded');await settle(o,'paid');const a=last(o),pi=await stripe(`/payment_intents/${a.intent_ref}?expand[]=latest_charge`,{account:MERCHANT}),fee=await stripe('/application_fees/'+pi.latest_charge.application_fee);
 assert.deepEqual([pi.amount_received,pi.metadata.hoc_tip_cents,fee.amount,a.fee_cents,a.tip_cents],[4860,'500',1650,1150,500]);tipped=o;
});
await proof('tip refunded alone, once, with the fees untouched',async()=>{const a=await store('hoc_pay_find',{p_account:MERCHANT,p_intent:last(tipped).intent_ref});const r=await flow.refundTip(a);assert.deepEqual([r.refunded_cents,r.fee_refunded_cents,r.tip_refunded_cents],[500,0,500]);await flow.refundTip(a);
 assert.equal((await stripe('/refunds?payment_intent='+a.intent,{account:MERCHANT})).data.length,1);
 const pi=await stripe(`/payment_intents/${a.intent}?expand[]=latest_charge`,{account:MERCHANT}),fee=pi.latest_charge.application_fee,back=(await stripe(`/application_fees/${fee}/refunds`)).data;assert.deepEqual([pi.latest_charge.amount_refunded,back.length,back[0].amount,back[0].metadata.hoc_component,(await stripe('/application_fees/'+fee)).amount_refunded],[500,1,500,'tip',500])});
await proof('declined card closes the attempt and a new one can pay',async()=>{
 const bad=await saveCard('pm_card_chargeCustomerFail'),o=order();await pay(o,bad);assert.equal((await confirm(o)).error?.code,'card_declined');const old=last(o).intent_ref;await settle(o,'declined');
 assert.equal((await stripe('/payment_intents/'+old,{account:MERCHANT})).status,'canceled');await pay(o,card);await confirm(o);await settle(o,'paid');
});
await proof('3D Secure pending: order stays unpaid, same payment continues, cancel works',async()=>{
 const c=await saveCard('pm_card_threeDSecureOptional'),o=order();await pay(o,c);const r=await confirm(o,{'payment_method_options[card][request_three_d_secure]':'any'});assert.equal(r.status,'requires_action',r.error?.message);
 const pi=last(o).intent_ref;await settle(o,'unfinished');assert.equal(status(o),'awaiting');assert.equal((await pay(o,c)).status,'requires_action');assert.equal(last(o).intent_ref,pi);
 assert.equal((await api({action:'cancel',attemptId:last(o).id})).status,'canceled');assert.equal((await stripe('/payment_intents/'+pi,{account:MERCHANT})).status,'canceled');
});
await proof('partial refund, then full refund with the HOC fee, hold the order and balance the books',async()=>{
 const a=last(paid);let r=await stripe('/refunds',{account:MERCHANT,body:{payment_intent:a.intent_ref,amount:'1000'}});assert.ok(['succeeded','pending'].includes(r.status),r.error?.message);
 assert.equal((await notify('charge.refunded',null,{id:a.charge_ref,payment_intent:a.intent_ref})).outcome,'held',dbError);assert.deepEqual([last(paid).refunded_cents,last(paid).fee_refunded_cents,last(paid).hold],[1000,0,'partial_refund']);
 r=await stripe('/refunds',{account:MERCHANT,body:{payment_intent:a.intent_ref,refund_application_fee:'true'}});assert.ok(['succeeded','pending'].includes(r.status),r.error?.message);
 await notify('charge.refunded',null,{id:a.charge_ref,payment_intent:a.intent_ref});assert.deepEqual([last(paid).refunded_cents,last(paid).fee_refunded_cents,last(paid).hold],[4060,850,'refunded']);
 assert.equal(sql(`select coalesce(sum(cents),0) from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where j.order_id='${paid}' and account='processor_balance'`),'0');
});
await proof('dispute is seen and holds the order',async()=>{
 const c=await saveCard('pm_card_createDispute'),o=order();await pay(o,c);await confirm(o);let a;
 for(let i=0;i<12;i++){const d=await stripe('/disputes?payment_intent='+last(o).intent_ref,{account:MERCHANT});if(d.data?.length)break;await new Promise(r=>setTimeout(r,1000))}
 await settle(o,'held');a=last(o);await notify('charge.dispute.created',null,{id:'dp_local000001',payment_intent:a.intent_ref});a=last(o);assert.equal(a.state,'succeeded');assert.equal(a.dispute,'open');assert.ok(a.hold);
});
await proof('removed card is detached at the provider and cannot pay',async()=>{
 const m=sql(`select method_ref from mt_private.hoc_pay_consents where id='${card}'`);assert.equal((await api({action:'card_remove',consentId:card})).removed,true);assert.equal((await stripe('/payment_methods/'+m)).customer??null,null);assert.equal((await pay(order(),card)).http,422);
});
await proof('no provider secret reached the database',async()=>{assert.doesNotMatch(sql(`select string_agg(x::text,'') from (select to_jsonb(a) x from mt_private.hoc_pay_attempts a union all select to_jsonb(c) from mt_private.hoc_pay_consents c union all select to_jsonb(e) from mt_private.hoc_pay_events e) y`),/_secret_|_test_/)});
sql('update mt_private.hoc_pay_gate set sandbox_enabled=false');process.exit(failed?1:0);
