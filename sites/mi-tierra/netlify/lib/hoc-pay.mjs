// Server-only HOC Pay sandbox adapter. No public route, DB writes or live charges.
// Callers must derive merchant/account/customer/order bindings from authorized,
// server-owned records, never browser input. All currency values are integer cents.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
const ID=(prefix,value)=>typeof value==='string'&&new RegExp(`^${prefix}_[A-Za-z0-9]{6,100}$`).test(value);
const fail=message=>{throw new Error(message)};
const check=(ok,message)=>{if(!ok)fail(message)};
const money=v=>Number.isSafeInteger(v)&&v>=0&&v<=2_000_000;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const merchant=v=>typeof v==='string'&&/^[a-z0-9-]{1,80}$/.test(v);
const key=(operation,ref)=>`hoc-pay-${operation}-${createHash('sha256').update(ref).digest('hex')}`;
function orderFields(order){
 check(order&&uuid(order.id)&&merchant(order.merchant)&&ID('acct',order.accountId),'Invalid order binding');
 check(order.paymentStatus==='awaiting'&&order.sandbox===true,'Order is not payable in the sandbox');
 const {foodCents,taxCents,driverFeeCents,hocFeeCents,tipCents=0}=order;
 check([foodCents,taxCents,driverFeeCents,hocFeeCents,tipCents].every(money)&&foodCents>0&&hocFeeCents===100,'Invalid server-calculated amounts');
 const deliveryFeeCents=driverFeeCents+hocFeeCents,amount=foodCents+taxCents+deliveryFeeCents+tipCents;
 check(money(amount)&&amount>deliveryFeeCents,'Invalid payable amount');
 // Tips are not automatically allocated until an explicit tip policy is approved.
 check(tipCents===0,'Tip settlement policy not configured');
 return {amount,deliveryFeeCents};
}
export function makeStripeSandbox({secretKey,platformAccountId,fetchImpl=fetch}={}){
 check(typeof secretKey==='string'&&/^sk_test_[A-Za-z0-9]+$/.test(secretKey),'Sandbox key required; live keys forbidden');
 check(ID('acct',platformAccountId),'Sandbox platform account required');
 let platformChecked=false;
 async function request(path,{method='GET',accountId,body,idempotency}={}){
  const headers={Authorization:`Bearer ${secretKey}`};
  if(accountId){check(ID('acct',accountId)&&accountId!==platformAccountId,'Connected merchant account required');headers['Stripe-Account']=accountId;}
  if(idempotency)headers['Idempotency-Key']=idempotency;
  if(body)headers['Content-Type']='application/x-www-form-urlencoded';
  let response;try{response=await fetchImpl('https://api.stripe.com/v1'+path,{method,headers,body:body?new URLSearchParams(body):undefined,redirect:'error',signal:AbortSignal.timeout(15000)})}catch{fail('Stripe sandbox unavailable; retry using the same operation identifier');}
  check(response.ok,'Stripe sandbox request failed');
  let data;try{data=await response.json()}catch{fail('Invalid Stripe response')}
  check(data&&typeof data==='object'&&data.livemode!==true,'Unexpected live response');return data;
 }
 async function verifyPlatform(){
  if(platformChecked)return;
  const account=await request('/account');check(account.id===platformAccountId,'Stripe key is not bound to the HOC sandbox');platformChecked=true;
 }
 async function verifyMerchant(accountId){
  await verifyPlatform();check(ID('acct',accountId)&&accountId!==platformAccountId,'Connected merchant account required');
  const a=await request('/accounts/'+accountId);
  check(a.id===accountId&&a.charges_enabled===true&&a.payouts_enabled===true&&a.controller?.fees?.payer==='account'&&a.controller?.losses?.payments==='stripe','Merchant account not ready or responsibilities differ');
 }
 return Object.freeze({
  // SetupIntent is confirmed in Stripe-hosted Elements after the customer opts in.
  async createCardSetup({customerId,consentId}){
   check(ID('cus',customerId)&&uuid(consentId),'Verified customer and consent required');await verifyPlatform();
   const s=await request('/setup_intents',{method:'POST',idempotency:key('setup',customerId+':'+consentId),body:{customer:customerId,usage:'off_session','payment_method_types[]':'card'}});
   check(ID('seti',s.id)&&s.customer===customerId&&typeof s.client_secret==='string'&&s.livemode===false,'Invalid setup intent');
   return {setupIntentId:s.id,clientSecret:s.client_secret};
  },
  // Use a server-owned, customer-consented card reference. Never accept raw card data.
  // Stable idempotency keys cover the clone and intent independently.
  async createDirectPayment({order,customerId,paymentMethodId}){
   const {amount,deliveryFeeCents}=orderFields(order);
   check(ID('cus',customerId)&&ID('pm',paymentMethodId),'Verified saved card required');
   await verifyMerchant(order.accountId);
   const saved=await request('/payment_methods/'+paymentMethodId);
   check(saved.id===paymentMethodId&&saved.customer===customerId&&saved.type==='card'&&saved.livemode===false,'Saved card does not belong to customer');
   const clone=await request('/payment_methods',{method:'POST',accountId:order.accountId,idempotency:key('clone',order.id),body:{customer:customerId,payment_method:paymentMethodId}});
   check(ID('pm',clone.id)&&clone.livemode===false,'Invalid merchant card reference');
   // Leave confirmation to the customer's on-session checkout, including any 3DS.
   const p=await request('/payment_intents',{method:'POST',accountId:order.accountId,idempotency:key('intent',order.id),body:{amount:String(amount),currency:'usd',payment_method:clone.id,'payment_method_types[]':'card',application_fee_amount:String(deliveryFeeCents),'metadata[hoc_order_id]':order.id,'metadata[hoc_merchant]':order.merchant}});
   check(ID('pi',p.id)&&p.livemode===false&&p.amount===amount&&p.application_fee_amount===deliveryFeeCents&&typeof p.client_secret==='string','Invalid payment intent');
   return {paymentIntentId:p.id,clientSecret:p.client_secret};
  },
  // Only a verified, retrieved intent may become a candidate for the future receipt RPC.
  // This method does not modify the existing payment confirmation or dispatch gate.
  async verifyReceipt({order,paymentIntentId}){
   const {amount,deliveryFeeCents}=orderFields(order);check(ID('pi',paymentIntentId),'Invalid payment reference');await verifyMerchant(order.accountId);
   const p=await request('/payment_intents/'+paymentIntentId+'?expand%5B%5D=latest_charge',{accountId:order.accountId});
   const c=p.latest_charge;
   check(p.id===paymentIntentId&&p.livemode===false&&p.status==='succeeded'&&p.currency==='usd'&&p.amount===amount&&p.amount_received===amount&&p.application_fee_amount===deliveryFeeCents&&p.metadata?.hoc_order_id===order.id&&p.metadata?.hoc_merchant===order.merchant&&c?.paid===true&&c?.captured===true&&c?.currency==='usd'&&c?.amount===amount&&c?.refunded===false&&c?.amount_refunded===0&&c?.disputed===false,'Payment not verified for this order');
   return {provider:'stripe',reference:p.id,merchant:order.merchant,orderId:order.id,amountCents:amount,deliveryFeeCents,sandbox:true};
  }
 });
}
// Signature check before JSON parsing; caller must deduplicate event IDs transactionally
// and retrieve the actual intent in the matching merchant account before using the event.
export function verifyStripeSandboxEvent({rawBody,signature,webhookSecret,now=Date.now()}){
 check(typeof rawBody==='string'&&Buffer.byteLength(rawBody)<=256000&&typeof signature==='string'&&signature.length<=4096&&typeof webhookSecret==='string'&&webhookSecret.startsWith('whsec_'),'Invalid webhook');
 const pairs=signature.split(',').map(x=>x.split('='));const timestamps=pairs.filter(x=>x[0]==='t');
 check(timestamps.length===1&&/^\d{1,12}$/.test(timestamps[0][1]),'Invalid webhook timestamp');const t=timestamps[0][1];
 check(Math.abs(now/1000-Number(t))<=300,'Expired webhook');
 const expected=createHmac('sha256',webhookSecret).update(`${t}.${rawBody}`).digest();
 check(pairs.some(([k,v])=>k==='v1'&&typeof v==='string'&&/^[0-9a-f]{64}$/i.test(v)&&timingSafeEqual(expected,Buffer.from(v,'hex'))),'Invalid webhook signature');
 let e;try{e=JSON.parse(rawBody)}catch{fail('Invalid webhook JSON')}
 check(e?.livemode===false&&ID('evt',e.id)&&ID('acct',e.account)&&typeof e.type==='string','Invalid sandbox Connect event');
 return e;
}
