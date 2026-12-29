import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {makeStripeSandbox,verifyStripeSandboxEvent} from '../netlify/lib/hoc-pay.mjs';
const platformAccountId='acct_platform123',accountId='acct_restaurant123',customerId='cus_customer123',paymentMethodId='pm_saved123';
const order={id:'00000000-0000-4000-8000-000000000001',merchant:'mi-tierra',accountId,foodCents:3000,taxCents:210,driverFeeCents:500,hocFeeCents:100,sandbox:true,paymentStatus:'awaiting'};
const intent={id:'pi_payment123',livemode:false,status:'succeeded',currency:'usd',amount:3810,amount_received:3810,application_fee_amount:600,metadata:{hoc_order_id:order.id,hoc_merchant:order.merchant},latest_charge:{paid:true,captured:true,amount:3810,currency:'usd',refunded:false,amount_refunded:0,disputed:false},client_secret:'pi_payment123_secret_test'};
function fixture(overrides={}){
 const calls=[];
 const fetchImpl=async(url,opts)=>{
  assert.equal(new URL(url).origin,'https://api.stripe.com');
  const path=new URL(url).pathname;calls.push({path,...opts,body:opts.body?Object.fromEntries(opts.body):null});
  const fixtures={
   '/v1/account':{id:platformAccountId},
   ['/v1/accounts/'+accountId]:{id:accountId,charges_enabled:true,payouts_enabled:true,controller:{fees:{payer:'account'},losses:{payments:'stripe'}}},
   '/v1/setup_intents':{id:'seti_setup123',customer:customerId,client_secret:'seti_setup123_secret_test',livemode:false},
   ['/v1/payment_methods/'+paymentMethodId]:{id:paymentMethodId,customer:customerId,type:'card',livemode:false},
   '/v1/payment_methods':{id:'pm_clone123',livemode:false},
   '/v1/payment_intents':intent,
   '/v1/payment_intents/pi_payment123':intent
  };
  assert.ok(path in fixtures,'Unknown API call '+path);
  const data=overrides[path]??fixtures[path];return Response.json(data,{status:200});
 };
 const adapter=makeStripeSandbox({secretKey:'sk_test_fake123',platformAccountId,fetchImpl});return {adapter,calls};
}
test('rejects live keys and missing platform binding',()=>{assert.throws(()=>makeStripeSandbox({secretKey:'sk_live_fake',platformAccountId}));assert.throws(()=>makeStripeSandbox({secretKey:'sk_test_fake'}))});
test('card setup remains on platform with consent and repeat-safe key',async()=>{const {adapter,calls}=fixture();const input={customerId,consentId:order.id};await adapter.createCardSetup(input);await adapter.createCardSetup(input);const posts=calls.filter(c=>c.method==='POST');assert.equal(posts.length,2);assert.equal(posts[0].headers['Idempotency-Key'],posts[1].headers['Idempotency-Key']);assert.equal(posts[0].headers['Stripe-Account'],undefined);assert.equal(posts[0].body['payment_method_types[]'],'card');await assert.rejects(adapter.createCardSetup({customerId}))});
test('direct charge is merchant-scoped, one charge for exact total, no destination transfer',async()=>{const {adapter,calls}=fixture();const args={order,customerId,paymentMethodId};await adapter.createDirectPayment(args);await adapter.createDirectPayment(args);const posts=calls.filter(c=>c.method==='POST');assert.equal(posts.length,4);for(const c of posts)assert.equal(c.headers['Stripe-Account'],accountId);assert.equal(posts[0].headers['Idempotency-Key'],posts[2].headers['Idempotency-Key']);assert.equal(posts[1].headers['Idempotency-Key'],posts[3].headers['Idempotency-Key']);assert.equal(posts[1].body.amount,'3810');assert.equal(posts[1].body.application_fee_amount,'600');assert.equal(posts[1].body['metadata[hoc_order_id]'],order.id);assert.equal(posts[1].body.confirm,undefined);assert.equal(posts[1].body.transfer_data,undefined)});
test('fails closed on invalid fees, live order, wrong state, tips, wrong platform',async()=>{for(const change of [{hocFeeCents:99},{sandbox:false},{paymentStatus:'confirmed'},{foodCents:-1},{taxCents:1.5},{tipCents:100},{accountId:platformAccountId}]){const {adapter,calls}=fixture();await assert.rejects(adapter.createDirectPayment({order:{...order,...change},customerId,paymentMethodId}));assert.equal(calls.filter(c=>c.method==='POST').length,0)}});
test('fails closed on wrong key account, disabled merchant or liability shift',async()=>{for(const overrides of [{'/v1/account':{id:accountId}},{['/v1/accounts/'+accountId]:{id:accountId,charges_enabled:false}},{['/v1/accounts/'+accountId]:{id:accountId,charges_enabled:true,payouts_enabled:true,controller:{fees:{payer:'application'},losses:{payments:'application'}}}}]){const {adapter,calls}=fixture(overrides);await assert.rejects(adapter.createDirectPayment({order,customerId,paymentMethodId}));assert.equal(calls.filter(c=>c.method==='POST').length,0)}});
test('rejects cross-customer saved cards before clone',async()=>{const {adapter,calls}=fixture({['/v1/payment_methods/'+paymentMethodId]:{id:paymentMethodId,customer:'cus_other123',type:'card',livemode:false}});await assert.rejects(adapter.createDirectPayment({order,customerId,paymentMethodId}));assert.equal(calls.filter(c=>c.method==='POST').length,0)});
test('verified receipt is only a sandbox candidate, no database writes',async()=>{const {adapter,calls}=fixture();const r=await adapter.verifyReceipt({order,paymentIntentId:intent.id});assert.deepEqual(r,{provider:'stripe',reference:intent.id,merchant:order.merchant,orderId:order.id,amountCents:3810,deliveryFeeCents:600,sandbox:true});assert.ok(calls.every(c=>c.method==='GET'));assert.equal(calls.at(-1).headers['Stripe-Account'],accountId)});
test('rejects mismatched, pending, refunded, disputed, underpaid and live receipts',async()=>{for(const change of [{status:'requires_action'},{livemode:true},{amount_received:3809},{currency:'eur'},{application_fee_amount:500},{metadata:{...intent.metadata,hoc_merchant:'another-restaurant'}},{metadata:{...intent.metadata,hoc_order_id:'another-order'}},{latest_charge:{...intent.latest_charge,amount_refunded:100}},{latest_charge:{...intent.latest_charge,disputed:true}},{latest_charge:null}]){const {adapter}=fixture({'/v1/payment_intents/pi_payment123':{...intent,...change}});await assert.rejects(adapter.verifyReceipt({order,paymentIntentId:intent.id}))}});
test('webhook signature is checked on the raw body with replay freshness and sandbox scope',()=>{const now=1700000000000,t=now/1000,webhookSecret='whsec_test_fixture',rawBody=JSON.stringify({id:'evt_event123',account:accountId,type:'payment_intent.succeeded',livemode:false});const sig=body=>'t='+t+',v1='+createHmac('sha256',webhookSecret).update(t+'.'+body).digest('hex');const args={rawBody,signature:sig(rawBody),webhookSecret,now};assert.equal(verifyStripeSandboxEvent(args).account,accountId);assert.throws(()=>verifyStripeSandboxEvent({...args,rawBody:rawBody+' '}));assert.throws(()=>verifyStripeSandboxEvent({...args,now:now+301000}));const live=rawBody.replace('false','true');assert.throws(()=>verifyStripeSandboxEvent({...args,rawBody:live,signature:sig(live)}));assert.throws(()=>verifyStripeSandboxEvent({...args,signature:'t='+t+',v1=1234'}))});
