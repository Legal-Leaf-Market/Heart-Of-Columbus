// Server-only HOC Pay sandbox adapter. No public route, no database writes, no live charges.
// Callers pass bindings loaded from server-owned records (see hoc-pay-flow.mjs), never
// browser input. All money is integer cents. Nothing here logs, and errors never carry
// provider response text, keys or client secrets.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
// Pinned so an account level upgrade can never change response shapes underneath us.
export const STRIPE_VERSION='2026-12-16.endive';
const ID=(prefix,value)=>typeof value==='string'&&new RegExp(`^(?:${prefix})_[A-Za-z0-9]{6,100}$`).test(value);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const cents=v=>Number.isSafeInteger(v)&&v>=0&&v<=2_000_000;
// kind: 'rejected' nothing happened. 'ambiguous' it may have happened, so keep the same
// attempt and key. 'retry' it was refused before running. 'mismatch' data failed our checks.
export class PayError extends Error{
 constructor(message,kind='rejected',{status=null,code=null,requestId=null}={}){super(message);this.name='PayError';Object.assign(this,{kind,status,code,requestId});}
}
const check=(ok,message,kind='mismatch')=>{if(!ok)throw new PayError(message,kind)};
const safe=v=>typeof v==='string'&&/^[A-Za-z0-9_]{1,80}$/.test(v)?v:null;
const key=(operation,ref)=>`hoc-pay-${operation}-${createHash('sha256').update(ref).digest('hex')}`;
const ref=v=>typeof v==='string'?v:v?.id??null;

function attemptFields(a){
 check(a&&uuid(a.attempt_id)&&uuid(a.order_id)&&typeof a.merchant==='string'&&/^[a-z0-9-]{1,80}$/.test(a.merchant)&&ID('acct',a.account),'Invalid payment attempt');
 check(cents(a.total_cents)&&cents(a.fee_cents)&&a.fee_cents>0&&a.fee_cents<a.total_cents,'Invalid payment amounts');
 return a;
}

export function makeStripeSandbox({secretKey,platformAccountId,fetchImpl=fetch}={}){
 // A restricted key (rk_test_) limited to the calls below is preferred.
 check(typeof secretKey==='string'&&/^(?:sk|rk)_test_[A-Za-z0-9_]+$/.test(secretKey),'Sandbox key required; live keys forbidden','rejected');
 check(ID('acct',platformAccountId),'Sandbox platform account required','rejected');
 let platformChecked=false;
 async function request(path,{method='GET',accountId,body,idempotency,account=false}={}){
  const headers={Authorization:`Bearer ${secretKey}`,'Stripe-Version':STRIPE_VERSION};
  if(accountId!==undefined){check(ID('acct',accountId)&&accountId!==platformAccountId,'Connected merchant account required');headers['Stripe-Account']=accountId;}
  if(method==='POST'){check(typeof idempotency==='string','Idempotency key required');headers['Idempotency-Key']=idempotency;headers['Content-Type']='application/x-www-form-urlencoded';}
  let response;
  try{response=await fetchImpl('https://api.stripe.com/v1'+path,{method,headers,body:method==='POST'?new URLSearchParams(body||{}):undefined,redirect:'error',signal:AbortSignal.timeout(15000)})}
  catch{throw new PayError('Payment provider did not answer',method==='POST'?'ambiguous':'retry')}
  let data=null;try{data=await response.json()}catch{}
  if(!response.ok){
   const e=data?.error,info={status:response.status,code:safe(e?.decline_code)||safe(e?.code)||safe(e?.type),requestId:safe(response.headers.get('request-id'))};
   // 409 means the same key is still running; 429 was refused before running. Both keep the key.
   if(response.status===409||response.status===429)throw new PayError('Payment provider is busy','retry',info);
   if(response.status>=500||e?.type==='idempotency_error')throw new PayError('Payment provider result is unknown',method==='POST'?'ambiguous':'retry',info);
   throw new PayError('Payment provider refused the request','rejected',info);
  }
  if(!data||typeof data!=='object')throw new PayError('Unreadable provider response',method==='POST'?'ambiguous':'retry');
  // Account objects have no livemode field. Everything else must say false out loud.
  check(account?data.livemode!==true:data.livemode===false||(data.object==='list'&&Array.isArray(data.data)&&data.data.every(x=>x.livemode===false)),'Unexpected live response');
  return data;
 }
 async function verifyPlatform(){
  if(platformChecked)return;
  const a=await request('/account',{account:true});check(a.id===platformAccountId,'Provider key does not belong to the HOC sandbox');platformChecked=true;
 }
 // Checked before every charge, because a restaurant can lose capabilities at any time.
 async function verifyMerchant(accountId){
  await verifyPlatform();check(ID('acct',accountId)&&accountId!==platformAccountId,'Connected merchant account required');
  const a=await request('/accounts/'+accountId,{account:true}),c=a.controller;
  check(a.id===accountId&&a.charges_enabled===true&&a.payouts_enabled===true&&a.capabilities?.card_payments==='active','Restaurant account is not ready');
  check(c?.type==='application'&&c.is_controller===true&&c.fees?.payer==='account'&&c.losses?.payments==='stripe'&&c.requirement_collection==='stripe'&&c.stripe_dashboard?.type==='full','Restaurant account responsibilities differ from the agreement');
  return {account:accountId,ready:true};
 }
 function verifyIntent(a,p){
  check(p&&ID('pi',p.id)&&p.livemode===false&&p.currency==='usd'&&p.amount===a.total_cents&&p.application_fee_amount===a.fee_cents
   &&p.metadata?.hoc_attempt_id===a.attempt_id&&p.metadata?.hoc_order_id===a.order_id&&p.metadata?.hoc_merchant===a.merchant
   &&!p.transfer_data&&!p.on_behalf_of&&(p.capture_method===undefined||p.capture_method==='automatic'||p.capture_method==='automatic_async'),'Payment does not match this attempt');
  return p;
 }
 const intentPath=id=>{check(ID('pi',id),'Invalid payment reference');return '/payment_intents/'+id};
 const bound=(a,intentId)=>{attemptFields(a);check(ID('pi',a.intent)&&a.intent===intentId,'Payment is not the one recorded for this attempt')};
 const api={
  verifyMerchant,
  async createCustomer({userId}){
   check(uuid(userId),'Verified customer required');await verifyPlatform();
   const c=await request('/customers',{method:'POST',idempotency:key('customer',userId),body:{'metadata[hoc_user_id]':userId}});
   check(ID('cus',c.id),'Invalid provider customer');return {customerId:c.id};
  },
  // Confirmed by the customer in hosted Elements on the platform account after opting in.
  // on_session matches the consent wording: no charge without the customer at checkout.
  async createCardSetup({customerId,consentId}){
   check(ID('cus',customerId)&&uuid(consentId),'Recorded customer consent required');await verifyPlatform();
   const s=await request('/setup_intents',{method:'POST',idempotency:key('setup',consentId),body:{customer:customerId,usage:'on_session','allowed_payment_method_types[]':'card','metadata[hoc_consent_id]':consentId}});
   check(ID('seti',s.id)&&s.customer===customerId&&s.metadata?.hoc_consent_id===consentId&&typeof s.client_secret==='string','Invalid card setup');
   return {setupIntentId:s.id,clientSecret:s.client_secret};
  },
  // The browser saying "saved" is not evidence. Read the finished setup back.
  async verifyCardSetup({setupIntentId,customerId,consentId}){
   check(ID('seti',setupIntentId)&&ID('cus',customerId)&&uuid(consentId),'Recorded customer consent required');await verifyPlatform();
   const s=await request('/setup_intents/'+setupIntentId+'?expand%5B%5D=payment_method'),m=s.payment_method,card=m?.card;
   check(s.id===setupIntentId&&s.status==='succeeded'&&s.usage==='on_session'&&s.customer===customerId&&s.metadata?.hoc_consent_id===consentId
    &&ID('pm',m?.id)&&m.livemode===false&&m.type==='card'&&m.customer===customerId&&/^\d{4}$/.test(card?.last4||'')&&/^[a-z_]{2,30}$/.test(card?.brand||'')&&Number.isInteger(card.exp_month)&&Number.isInteger(card.exp_year),'Card setup is not complete');
   return {methodId:m.id,brand:card.brand,last4:card.last4,expMonth:card.exp_month,expYear:card.exp_year};
  },
  async detachCard({methodId}){
   check(ID('pm',methodId),'Invalid card reference');await verifyPlatform();
   const m=await request('/payment_methods/'+methodId);
   if(m.customer){const d=await request('/payment_methods/'+methodId+'/detach',{method:'POST',idempotency:key('detach',methodId)});check(d.id===methodId&&!d.customer,'Card was not removed')}
   return {detached:true};
  },
  // A provider copy is a separate object. Store its id so a retry sends identical parameters.
  async cloneCard({attempt,customerId,methodId}){
   const a=attemptFields(attempt);check(ID('cus',customerId)&&ID('pm',methodId),'Verified saved card required');await verifyMerchant(a.account);
   const saved=await request('/payment_methods/'+methodId);
   check(saved.id===methodId&&saved.customer===customerId&&saved.type==='card','Saved card does not belong to this customer');
   const c=await request('/payment_methods',{method:'POST',accountId:a.account,idempotency:key('clone',a.attempt_id),body:{customer:customerId,payment_method:methodId}});
   check(ID('pm',c.id)&&c.id!==methodId&&c.type==='card','Invalid restaurant card copy');return {cloneId:c.id};
  },
  // Left unconfirmed. The customer confirms on session in the restaurant account context,
  // including any 3D Secure step, so nothing is charged by the server alone.
  async createIntent({attempt}){
   const a=attemptFields(attempt);check(ID('pm',a.clone)&&!a.intent,'Attempt is not ready for a payment');await verifyMerchant(a.account);
   const p=verifyIntent(a,await request('/payment_intents',{method:'POST',accountId:a.account,idempotency:key('intent',a.attempt_id),body:{amount:String(a.total_cents),currency:'usd',payment_method:a.clone,'allowed_payment_method_types[]':'card',application_fee_amount:String(a.fee_cents),
    'metadata[hoc_attempt_id]':a.attempt_id,'metadata[hoc_order_id]':a.order_id,'metadata[hoc_merchant]':a.merchant}}));
   check(typeof p.client_secret==='string','Invalid payment');
   return {intentId:p.id,status:p.status,clientSecret:p.client_secret};
  },
  async readIntent({attempt}){
   const a=attemptFields(attempt);bound(a,a.intent);await verifyPlatform();
   const p=verifyIntent(a,await request(intentPath(a.intent),{accountId:a.account}));check(p.id===a.intent,'Payment does not match this attempt');
   return {intentId:p.id,status:p.status,clientSecret:p.client_secret,declineCode:safe(p.last_payment_error?.decline_code)||safe(p.last_payment_error?.code)};
  },
  // Safe against a race with the customer: whatever the provider says last is returned.
  async cancelIntent({attempt}){
   const a=attemptFields(attempt);let now=await api.readIntent({attempt:a});
   if(now.status!=='canceled'&&now.status!=='succeeded'){
    try{await request(intentPath(a.intent)+'/cancel',{method:'POST',accountId:a.account,idempotency:key('cancel',a.attempt_id)})}catch(e){if(e.kind!=='rejected')throw e}
    now=await api.readIntent({attempt:a});
   }
   return {status:now.status};
  },
  // Recovery after an unknown result: list, do not search, because search lags behind.
  async findIntent({attempt}){
   const a=attemptFields(attempt),start=Math.floor(Date.parse(a.started_at)/1000);check(Number.isFinite(start),'Attempt was never started');await verifyPlatform();
   const found=[];let after='';
   for(let page=0;page<50;page++){
    const list=await request(`/payment_intents?limit=100&created%5Bgte%5D=${start-300}&created%5Blte%5D=${start+90000}${after}`,{accountId:a.account});
    check(Array.isArray(list.data)&&typeof list.has_more==='boolean','Unreadable payment list');
    found.push(...list.data.filter(p=>p.metadata?.hoc_attempt_id===a.attempt_id));
    if(!list.has_more){check(found.length<2,'More than one payment for this attempt');if(!found.length)return null;const p=verifyIntent(a,found[0]);return {intentId:p.id,status:p.status}}
    const last=list.data.at(-1)?.id;check(ID('pi',last),'Unreadable payment list');after='&starting_after='+last;
   }
   throw new PayError('Too many payments to reconcile automatically','retry');
  },
  // Reads the payment, its charge and the fee HOC actually received. No database writes.
  async verifyReceipt({attempt,intentId}){
   const a=attemptFields(attempt);bound(a,intentId);await verifyPlatform();
   const p=verifyIntent(a,await request(intentPath(intentId)+'?expand%5B%5D=latest_charge',{accountId:a.account})),c=p.latest_charge;
   check(p.id===intentId&&p.status==='succeeded'&&p.amount_received===a.total_cents,'Payment is not complete');
   check(c&&typeof c==='object'&&ID('ch|py',c.id)&&c.livemode===false&&c.payment_intent===intentId&&c.paid===true&&c.captured===true&&c.status==='succeeded'&&c.currency==='usd'&&c.amount===a.total_cents&&c.amount_captured===a.total_cents
    &&c.application_fee_amount===a.fee_cents&&!c.transfer_data&&!c.on_behalf_of,'Charge does not match this attempt');
   check(typeof c.refunded==='boolean'&&cents(c.amount_refunded)&&typeof c.disputed==='boolean','Unreadable charge');
   // Direct charge fees are created a moment later, so a missing one means ask again.
   if(!c.application_fee)throw new PayError('Collected fee is not recorded yet','retry');
   const f=await api.readFee({attempt:a,chargeId:c.id,feeId:ref(c.application_fee)});
   // Real money still has to be recorded when it was already sent back, but it can never
   // release a delivery.
   const reversed=c.refunded||c.amount_refunded!==0||c.disputed||f.refundedCents!==0;
   return {provider:'stripe',reversed,intentId,chargeId:c.id,totalCents:a.total_cents,feeCents:a.fee_cents,sandbox:true};
  },
  async readFee({attempt,chargeId,feeId}){
   check(ID('fee',feeId),'Invalid fee reference');const f=await request('/application_fees/'+feeId);
   check(f.id===feeId&&ref(f.account)===attempt.account&&ref(f.charge)===chargeId&&f.currency==='usd'&&f.amount===attempt.fee_cents&&cents(f.amount_refunded)&&f.amount_refunded<=f.amount,'Collected fee does not match this attempt');
   return {refundedCents:f.amount_refunded};
  },
  // Current refund and dispute totals, whatever order the notifications arrived in.
  async readReversals({attempt,intentId}){
   const a=attemptFields(attempt);bound(a,intentId);await verifyPlatform();
   const observedAt=new Date().toISOString();
   const p=verifyIntent(a,await request(intentPath(intentId)+'?expand%5B%5D=latest_charge',{accountId:a.account})),c=p.latest_charge;
   check(p.id===intentId&&ID('ch|py',c?.id)&&c.id===a.charge&&c.payment_intent===intentId&&cents(c.amount_refunded)&&c.amount_refunded<=a.total_cents,'Charge does not match this attempt');
   const f=await api.readFee({attempt:a,chargeId:c.id,feeId:ref(c.application_fee)});
   const list=await request('/disputes?limit=100&payment_intent='+intentId,{accountId:a.account});check(Array.isArray(list.data)&&list.has_more===false,'Unreadable dispute list');
   const s=list.data.map(d=>d.status),won=['won','warning_closed','prevented'];
   // Unknown future statuses count as open, which holds the order.
   const dispute=s.includes('lost')?'lost':s.some(x=>!won.includes(x))?'open':s.length?'won':c.disputed?'open':'none';
   return {observedAt,refundedCents:c.amount_refunded,feeRefundedCents:f.refundedCents,dispute};
  }
 };
 return Object.freeze(api);
}
// Signature first, on the raw body. Freshness is not replay defense: the event id must
// also be claimed in the database, and the payment read back from the provider.
export function verifyStripeSandboxEvent({rawBody,signature,webhookSecret,platformAccountId,now=Date.now()}){
 const bad=(ok,message)=>check(ok,message,'rejected');
 const secrets=[].concat(webhookSecret);// two while a signing secret is being rotated
 bad(typeof rawBody==='string'&&Buffer.byteLength(rawBody)<=256000&&typeof signature==='string'&&signature.length<=4096&&secrets.length>0&&secrets.length<=2&&secrets.every(s=>typeof s==='string'&&/^whsec_.{8,}$/.test(s))&&ID('acct',platformAccountId),'Invalid webhook');
 const pairs=signature.split(',').map(x=>x.trim().split('='));const times=pairs.filter(x=>x[0]==='t');
 bad(times.length===1&&/^\d{1,12}$/.test(times[0][1]),'Invalid webhook timestamp');const t=times[0][1];
 const given=pairs.filter(([k,v])=>k==='v1'&&/^[0-9a-f]{64}$/i.test(v||'')).map(([,v])=>Buffer.from(v,'hex'));
 bad(secrets.some(s=>{const expected=createHmac('sha256',s).update(`${t}.${rawBody}`).digest();return given.some(g=>timingSafeEqual(expected,g))}),'Invalid webhook signature');
 bad(Math.abs(now/1000-Number(t))<=300,'Expired webhook');
 let e;try{e=JSON.parse(rawBody)}catch{bad(false,'Invalid webhook JSON')}
 const o=e?.data?.object;
 bad(e?.livemode===false&&ID('evt',e.id)&&typeof e.type==='string'&&/^[a-z_.]{3,80}$/.test(e.type)&&(e.account===undefined||ID('acct',e.account)),'Invalid sandbox event');
 // Payments happen on a restaurant account; card setup happens on the platform itself.
 const connected=e.account!==undefined&&e.account!==platformAccountId;
 return {id:e.id,type:e.type,account:e.account??platformAccountId,connected,objectId:typeof o?.id==='string'?o.id:null,
  intentId:e.type.startsWith('payment_intent.')?o?.id??null:ref(o?.payment_intent),bodyHash:createHash('sha256').update(rawBody).digest('hex')};
}
