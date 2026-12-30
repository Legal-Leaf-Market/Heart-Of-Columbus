import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {checkoutLines} from '../app/merchant-checkout.mjs';
import {SQUARE_SANDBOX,SQUARE_VERSION,readSquareCandidate,squareWebhookHint,verifySquareEvidence} from '../netlify/lib/square-proof.mjs';
const usd=amount=>({currency:'USD',amount});
const fixture=()=>{
 const binding={mode:'sandbox',merchant:'practice-square',squareMerchantId:'MTEST',locationId:'LTEST'};
 const quote={merchant_id:binding.merchant,code:'HOC-0123456789AB',created_at:'2026-12-29T16:00:00Z',expires_at:'2026-12-29T18:00:00Z',distance_meters:7644,food_cents:2700,discount_cents:300,tax_cents:189,driver_fee_cents:1050,hoc_fee_cents:100,tip_cents:500,total_cents:4539};
 const location={id:'LTEST',merchant_id:'MTEST',status:'ACTIVE',country:'US',currency:'USD'};
 const line=(uid,name,gross,off,tax)=>({uid,name,quantity:'1',base_price_money:usd(gross),gross_sales_money:usd(gross),total_discount_money:usd(off),total_tax_money:usd(tax),total_money:usd(gross-off+tax)});
 const order={id:'OTEST',location_id:'LTEST',reference_id:quote.code,state:'COMPLETED',total_money:usd(4539),total_tax_money:usd(189),total_discount_money:usd(300),total_tip_money:usd(0),total_service_charge_money:usd(0),line_items:[line('food','Test food',3000,300,189),...checkoutLines(quote).map(x=>line(x.kind,x.title,x.cents,0,0))],tenders:[{payment_id:'PTEST',location_id:'LTEST',type:'CARD',amount_money:usd(4539)}]};
 const payment={id:'PTEST',order_id:'OTEST',location_id:'LTEST',status:'COMPLETED',source_type:'CARD',amount_money:usd(4539),total_money:usd(4539),card_details:{status:'CAPTURED',card:{last_4:'9999'},card_payment_timeline:{captured_at:'2026-12-29T16:20:00Z'}},customer_id:'PRIVATE_TEST_CUSTOMER',receipt_url:'https://private.invalid/receipt'};
 return {binding,quote,location,order,payment,now:Date.parse('2026-12-29T16:30:00Z')};
};
test('exact HOC quote matches Square order and captured tender, returns non-dispatchable test evidence only',()=>{
 const f=fixture(),x=verifySquareEvidence(f);assert.equal(x.kind,'verified_candidate');
 assert.deepEqual([x.driver_fee_cents,x.tip_cents,x.hoc_fee_cents,x.total_cents],[1050,500,100,4539]);assert.equal(x.test,true);assert.equal(x.dispatchAllowed,false);assert.match(x.paymentHash,/^[a-f0-9]{64}$/);
 assert.deepEqual(x,verifySquareEvidence(f));assert.doesNotMatch(JSON.stringify(x),/9999|PRIVATE_TEST_CUSTOMER|private\.invalid|PTEST|OTEST/);
});
const checks=[
 ['real environment',f=>f.binding.mode='production','sandbox_only'],
 ['different HOC merchant',f=>f.quote.merchant_id='another-shop','invalid_quote'],
 ['wrong quote fee',f=>f.quote.hoc_fee_cents=99,'invalid_quote'],
 ['scheduled or outside territory',f=>f.quote.distance_meters=12071,'invalid_quote'],
 ['mismatched route calculation',f=>f.quote.distance_meters=3218,'invalid_quote'],
 ['tip over approved cap',f=>f.quote.tip_cents=20001,'invalid_quote'],
 ['different Square merchant',f=>f.location.merchant_id='MOTHER','location_mismatch'],
 ['different Square location',f=>f.payment.location_id='LOTHER','order_mismatch'],
 ['different provider order',f=>f.payment.order_id='OOTHER','order_mismatch'],
 ['wrong quote code',f=>f.order.reference_id='HOC-000000000000','order_mismatch'],
 ['open order',f=>f.order.state='OPEN','not_captured'],
 ['cash',f=>f.payment.source_type='CASH','not_captured'],
 ['authorization only',f=>f.payment.card_details.status='AUTHORIZED','not_captured'],
 ['capture after expiry',f=>{f.payment.card_details.card_payment_timeline.captured_at='2026-12-29T18:01:00Z';f.now=Date.parse('2026-12-29T19:00:00Z')},'capture_outside_quote'],
 ['capture before quote',f=>f.payment.card_details.card_payment_timeline.captured_at='2026-12-29T15:59:00Z','capture_outside_quote'],
 ['missing capture timestamp',f=>delete f.payment.card_details.card_payment_timeline,'capture_outside_quote'],
 ['completed payment with refund',f=>f.payment.refunded_money=usd(1),'refund_review'],
 ['pending or unknown refund',f=>f.payment.refund_ids=['RTEST'],'refund_review'],
 ['native gratuity',f=>f.payment.tip_money=usd(1),'extra_charge_or_tip'],
 ['app fee',f=>f.payment.app_fee_money=usd(1),'extra_charge_or_tip'],
 ['native service charge',f=>f.order.total_service_charge_money=usd(1),'extra_charge_or_tip'],
 ['wrong amount',f=>f.payment.total_money=usd(4538),'total_mismatch'],
 ['wrong currency',f=>f.order.total_money.currency='CAD','total_mismatch'],
 ['remaining balance',f=>f.order.net_amount_due_money=usd(1),'total_mismatch'],
 ['net amount reduced',f=>f.order.net_amounts={total_money:usd(4538)},'total_mismatch'],
 ['split tender',f=>f.order.tenders.push({...f.order.tenders[0]}),'tender_mismatch'],
 ['tender does not match payment',f=>f.order.tenders[0].payment_id='POTHER','tender_mismatch'],
 ['discounted fee line',f=>{f.order.line_items[1].total_discount_money=usd(1);f.order.line_items[1].total_money=usd(1049)},'fee_line_mismatch'],
 ['duplicate fee line',f=>f.order.line_items.push({...f.order.line_items[1],uid:'dupe'}),'fee_line_mismatch'],
 ['missing fee line',f=>f.order.line_items.pop(),'line_totals_mismatch'],
 ['other quote line',f=>f.order.line_items[1].name='HOC driver delivery fee HOC-987654321ABC','unrecognized_line'],
 ['unknown grocery gift card',f=>f.order.line_items[0].item_type='GIFT_CARD','unrecognized_line'],
 ['line cents inconsistent',f=>f.order.line_items[0].total_money=usd(1),'line_money_mismatch']
];
for(const [name,mutate,reason] of checks)test('holds '+name,()=>{const f=fixture();mutate(f);assert.deepEqual(verifySquareEvidence(f),{kind:'hold',reason,test:true,dispatchAllowed:false})});
test('tax on delivery fee is reconciled as merchant tax, not guessed by HOC',()=>{
 const f=fixture();f.order.line_items[0].total_tax_money=usd(119);f.order.line_items[0].total_money=usd(2819);
 f.order.line_items[1].total_tax_money=usd(70);f.order.line_items[1].total_money=usd(1120);
 assert.equal(verifySquareEvidence(f).kind,'verified_candidate');
});
test('zero tip has no fee line',()=>{
 const f=fixture();f.quote.tip_cents=0;f.quote.total_cents=4039;f.order.line_items.pop();f.order.total_money=usd(4039);
 f.order.tenders[0].amount_money=usd(4039);f.payment.amount_money=usd(4039);f.payment.total_money=usd(4039);
 assert.equal(verifySquareEvidence(f).kind,'verified_candidate');
});
const secret='test-only-webhook-secret',notificationUrl='https://example.invalid/square-notice';
const sign=(raw,url=notificationUrl)=>createHmac('sha256',secret).update(url).update(raw).digest('base64');
test('exact raw webhook and configured URL produce only a sandbox hint, never proof',()=>{
 const {binding}=fixture(),e={merchant_id:'MTEST',event_id:'EVTEST',type:'payment.updated',data:{id:'PTEST',object:{payment:{id:'PTEST',location_id:'LTEST',status:'COMPLETED',customer_id:'private'}}}};
 const raw=Buffer.from(JSON.stringify(e)),sig=sign(raw),cfg={secret,notificationUrl,binding};
 assert.deepEqual(squareWebhookHint(raw,sig,cfg),{kind:'payment_hint',eventId:'EVTEST',paymentId:'PTEST',test:true});
 assert.equal(squareWebhookHint(Buffer.concat([raw,Buffer.from(' ')]),sig,cfg),null);
 assert.equal(squareWebhookHint(raw,sign(raw,'https://other.invalid'),cfg),null);
 assert.equal(squareWebhookHint(raw,sig,{...cfg,binding:{...binding,squareMerchantId:'WRONG'}}),null);
 assert.equal(squareWebhookHint(raw,sig,{...cfg,binding:{...binding,mode:'production'}}),null);
});
test('refund hint is scoped to merchant and location and contains no private payload',()=>{
 const {binding}=fixture(),raw=Buffer.from(JSON.stringify({merchant_id:'MTEST',event_id:'EVTEST',type:'refund.updated',data:{id:'RTEST',object:{refund:{id:'RTEST',payment_id:'PTEST',location_id:'LTEST',status:'PENDING',reason:'private'}}}}));
 assert.deepEqual(squareWebhookHint(raw,sign(raw),{secret,notificationUrl,binding}),{kind:'refund_hint',eventId:'EVTEST',paymentId:'PTEST',refundId:'RTEST',test:true});
});
test('sandbox client reads location, payment and order, pins API version and never sends writes',async()=>{
 const f=fixture(),calls=[];const fetchImpl=async(url,opts)=>{calls.push({url,opts});const paths={'/v2/locations/LTEST':{location:f.location},'/v2/payments/PTEST':{payment:f.payment},'/v2/orders/OTEST':{order:f.order}};return Response.json(paths[new URL(url).pathname])};
 const x=await readSquareCandidate({...f,paymentId:'PTEST',accessToken:'fake-token',fetchImpl});
 assert.equal(x.kind,'verified_candidate');assert.equal(calls.length,3);
 for(const {url,opts} of calls){assert.equal(new URL(url).origin,SQUARE_SANDBOX);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');assert.equal(opts.headers['Square-Version'],SQUARE_VERSION)}
});
test('wrong account, unsafe id, live mode, and revoked token fail closed without dispatch',async()=>{
 const f=fixture();let calls=0;const fetchImpl=async()=>{calls++;return Response.json({location:{...f.location,merchant_id:'WRONG'}})};
 assert.equal((await readSquareCandidate({...f,paymentId:'PTEST',accessToken:'fake-token',fetchImpl})).reason,'location_mismatch');assert.equal(calls,1);
 for(const x of [{binding:{...f.binding,mode:'production'}},{paymentId:'../bad'}])assert.equal((await readSquareCandidate({...f,paymentId:'PTEST',accessToken:'fake-token',fetchImpl,...x})).reason,'sandbox_only');
 assert.equal(calls,1);assert.equal((await readSquareCandidate({...f,paymentId:'PTEST',accessToken:'fake-token',fetchImpl:async()=>new Response('',{status:401})})).reason,'provider_unavailable');
});
