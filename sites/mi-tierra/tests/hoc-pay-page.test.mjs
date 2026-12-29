import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {handlePay} from '../netlify/functions/hoc-pay.mjs';import {handlePayWebhook} from '../netlify/functions/hoc-pay-webhook.mjs';
import {cardUsable,lines,orderView,phone} from '../app/hoc-pay-core.mjs';
const full={HOC_PAY_SANDBOX_ENABLED:'true',MT_SUPABASE_URL:'https://records.example.test',MT_SUPABASE_ANON_KEY:'anon',MT_SUPABASE_SERVICE_KEY:'service',HOC_PAY_STRIPE_TEST_KEY:'rk_test_x',HOC_PAY_STRIPE_TEST_PUBLISHABLE_KEY:'pk_test_x',HOC_PAY_STRIPE_PLATFORM:'acct_platform1',HOC_PAY_STRIPE_TEST_WEBHOOK_SECRET:'whsec_testonly1'};
const never=()=>{throw Error('no request may leave')},url='https://hoc.example.test/api/hoc-pay';
const get=env=>handlePay(new Request(url),{env:k=>env[k],fetchImpl:never}).then(r=>r.json());
const post=(body,{env=full,headers={}}={})=>handlePay(new Request(url,{method:'POST',headers:{origin:'https://hoc.example.test','content-type':'application/json',authorization:'Bearer t',...headers},body:typeof body==='string'?body:JSON.stringify(body)}),{env:k=>env[k],fetchImpl:never});
test('HOC Pay is closed unless every sandbox setting is present, and never opens with live keys',async()=>{
 assert.deepEqual(await get({}),{enabled:false});for(const k of Object.keys(full).filter(k=>!k.includes('WEBHOOK')))assert.deepEqual(await get({...full,[k]:''}),{enabled:false},k);
 for(const live of [{HOC_PAY_STRIPE_TEST_KEY:'rk_live_x'},{HOC_PAY_STRIPE_TEST_KEY:'sk_live_x'},{HOC_PAY_STRIPE_TEST_PUBLISHABLE_KEY:'pk_live_x'}])assert.deepEqual(await get({...full,...live}),{enabled:false});
 const open=await get(full);assert.equal(open.enabled,true);assert.doesNotMatch(JSON.stringify(open),/rk_|sk_|whsec|service|platform/);
 assert.equal((await post({action:'check'},{env:{}})).status,503);assert.equal((await handlePayWebhook(new Request(url,{method:'POST',body:'{}'}),{env:()=>undefined,fetchImpl:never})).status,503);
});
test('bad requests stop before anything is contacted',async()=>{
 const id='10000000-0000-4000-8000-000000000001',pay={action:'pay',orderId:id,consentId:id,totalCents:100};
 assert.equal((await post(pay,{headers:{origin:'https://elsewhere.example'}})).status,403);assert.equal((await post(pay,{headers:{authorization:''}})).status,401);assert.equal((await post(pay,{headers:{'content-type':'text/plain'}})).status,415);
 for(const b of ['x','null','[]',{action:'constructor'},{action:'refund'},{...pay,totalCents:'100'},{...pay,totalCents:1.5},{...pay,totalCents:0},{...pay,orderId:'1'},{action:'card_start',consentId:id,termsVersion:'v'},{action:'card_start',consentId:id,termsVersion:'v',agreed:'true'}])assert.equal((await post(b)).status,400,JSON.stringify(b));
 assert.equal((await post('x'.repeat(2001))).status,413);
 assert.equal((await handlePayWebhook(new Request(url,{method:'POST',body:'{}',headers:{'stripe-signature':'t=1,v1=00'}}),{env:k=>full[k],fetchImpl:never})).status,400);
});
test('page rules: exact totals, one next step, no payment on a closed order',()=>{
 const o={merchant:'Sample Shop',food_cents:3000,tax_cents:210,driver_fee_cents:750,hoc_fee_cents:100,total_cents:4060,delivery_status:'new',payment_status:'awaiting'};
 assert.equal(lines(o).length,4);assert.throws(()=>lines({...o,total_cents:4061}));assert.throws(()=>lines({...o,tax_cents:null,total_cents:3850}));
 assert.equal(orderView(o).step,'pay');for(const s of ['cancelled','assigned','picked_up'])assert.equal(orderView({...o,delivery_status:s}).step,'done');
 for(const s of ['created','provider_pending','intent_ready'])assert.equal(orderView({...o,attempt_state:s}).step,'unfinished');assert.equal(orderView({...o,attempt_state:'review'}).step,'wait');
 assert.match(orderView({...o,attempt_state:'succeeded',hold:'refund_due'}).text,/refund is due/);assert.equal(orderView({...o,payment_status:'confirmed'}).step,'done');
 assert.equal(phone('(812) 555-0190'),'+18125550190');assert.equal(phone('1 812 555 0190'),'+18125550190');assert.equal(phone('555'),null);
 assert.equal(cardUsable({exp_year:2026,exp_month:12},new Date(2026,11,31)),true);assert.equal(cardUsable({exp_year:2026,exp_month:11},new Date(2026,11,1)),false);
});
test('page has no card inputs of its own and says it is a test',()=>{
 const html=readFileSync(new URL('../hoc-pay.html',import.meta.url),'utf8');assert.doesNotMatch(html,/cc-number|cc-csc|cvc|cardnumber/i);assert.match(html,/Test mode/);assert.match(html,/noindex/);assert.doesNotMatch(html,/name="agreed"[^>]*checked/);
});
