// DRAFT, wired to nothing. Adds order records around the approved draft hybrid rule in PR 259:
// price and funding terms freeze before checkout, the actual driver type is recorded before each
// assignment, and only the final eligible driver is paid. Inputs must be verified server records.
export const POLICIES=Object.freeze(['HOC_POOL','MERCHANT_IN_HOUSE','MERCHANT_HYBRID']);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(x),cents=x=>Number.isSafeInteger(x)&&x>=0&&x<=100_000_000,time=x=>Number.isSafeInteger(x)&&x>=0;
// Never edited after this. The customer's price is the same whoever ends up delivering.
export function freezeTerms(x){
 const {orderId,merchantId,quoteVersion,policy,foodCents,taxCents,deliveryCents,tipCents,platformFeeCents,priorityMs=240000}=x;
 if(![orderId,merchantId,quoteVersion].every(id)||!POLICIES.includes(policy)||x.productClass!=='ordinary'||![foodCents,taxCents,deliveryCents,tipCents].every(cents)||foodCents===0||platformFeeCents!==100||!Number.isInteger(priorityMs)||priorityMs<180000||priorityMs>300000)throw Error('Invalid order terms');
 return Object.freeze({orderId,merchantId,quoteVersion,policy,foodCents,taxCents,deliveryCents,tipCents,platformFeeCents,priorityMs,totalCents:foodCents+taxCents+deliveryCents+tipCents+platformFeeCents});
}
// At checkout. The merchant's own account makes the whole charge. HOC gets applicationFeeCents.
export function collect(t){const pool=t.policy==='HOC_POOL',rest=t.deliveryCents+t.tipCents;return {applicationFeeCents:t.platformFeeCents+(pool?rest:0),merchantHoldsDeliveryCents:pool?0:t.deliveryCents,merchantHoldsTipCents:pool?0:t.tipCents}}
// The merchant paid HOC exactly this order's delivery fee and tip. Close is not enough.
export const remitted=(t,r)=>r?.verified===true&&id(r.evidenceId)&&r.orderId===t.orderId&&r.merchantId===t.merchantId&&r.quoteVersion===t.quoteVersion&&r.deliveryCents===t.deliveryCents&&r.tipCents===t.tipCents;
// Written before a driver is assigned, one row per attempt, never changed.
export function recordFulfillment(t,history,{attempt,mode,now,paidVerified,merchantOffer,remittance}){
 if(paidVerified!==true)throw Error('Order is not paid');
 if(!['HOC_DRIVER','MERCHANT_DRIVER'].includes(mode)||!time(now)||!Number.isInteger(attempt))throw Error('Invalid assignment');
 const last=history.at(-1);if(last?.attempt===attempt){if(last.mode!==mode)throw Error('Driver type already recorded for this attempt');return history}
 if(attempt!==(last?.attempt??0)+1)throw Error('Attempt out of order');
 if(t.policy==='HOC_POOL'&&mode!=='HOC_DRIVER'||t.policy==='MERCHANT_IN_HOUSE'&&mode!=='MERCHANT_DRIVER')throw Error('Driver type not allowed');
 if(t.policy==='MERCHANT_HYBRID'&&mode==='HOC_DRIVER'){
  if(merchantOffer?.attempt!==attempt||!time(merchantOffer.publishedAt)||now-merchantOffer.publishedAt<t.priorityMs)throw Error('Merchant drivers still come first');
  if(!remitted(t,remittance))throw Error('Overflow is not funded');
 }
 return Object.freeze([...history,Object.freeze({orderId:t.orderId,attempt,mode,recordedAt:now})]);
}
// Pays the driver who finished the final attempt, once. Earlier drivers earn nothing from it.
// remittanceToReturnCents: the merchant funded overflow, then its own driver finished the order.
export function settle(t,history,done,{remittance=null,existing=null}={}){
 const last=history.at(-1);
 if(!last||done?.status!=='completed'||done.orderId!==t.orderId||done.merchantId!==t.merchantId||done.attempt!==last.attempt||!id(done.driverId))throw Error('Not the final verified delivery');
 const hoc=last.mode==='HOC_DRIVER';if(done.driverMerchantId!==(hoc?null:t.merchantId))throw Error('Driver does not match the recorded type');
 const funded=t.policy==='MERCHANT_HYBRID'&&remitted(t,remittance);if(hoc&&t.policy==='MERCHANT_HYBRID'&&!funded)throw Error('Overflow is not funded');
 if(existing){if(existing.driverId!==done.driverId||existing.attempt!==done.attempt)throw Error('Order is already settled');return existing}
 return Object.freeze({orderId:t.orderId,attempt:done.attempt,driverId:done.driverId,mode:last.mode,hocPlatformCents:t.platformFeeCents,hocDriverFeeCents:hoc?t.deliveryCents:0,hocDriverTipCents:hoc?t.tipCents:0,merchantDeliveryCents:hoc?0:t.deliveryCents,merchantDriverTipCents:hoc?0:t.tipCents,remittanceToReturnCents:!hoc&&funded?t.deliveryCents+t.tipCents:0});
}
// What still has to move, given what the providers show already moved. Safe to ask again.
export function refundPlan(t,kind,{deliveredBy=null,remittance=null,customerRefunded=0,feeRefunded=0,remittanceReturned=0}={}){
 if(![customerRefunded,feeRefunded,remittanceReturned].every(cents)||!['tip','full'].includes(kind))throw Error('Invalid refund');
 // The payment draft already defines a tip refund after an HOC pool delivery. The rest is undecided.
 if(deliveredBy!==null&&!(kind==='tip'&&t.policy==='HOC_POOL'))return {hold:'policy_needed_after_delivery'};
 const pool=t.policy==='HOC_POOL',funded=t.policy==='MERCHANT_HYBRID'&&remitted(t,remittance),tip=kind==='tip';
 const want=[tip?t.tipCents:t.totalCents,tip?(pool?t.tipCents:0):collect(t).applicationFeeCents,funded?(tip?t.tipCents:t.deliveryCents+t.tipCents):0],got=[customerRefunded,feeRefunded,remittanceReturned];
 if(got.some((g,i)=>g!==0&&g!==want[i]))return {hold:'mixed_refunds_need_review'};
 const [customerCents,applicationFeeCents,remittanceReturnCents]=want.map((w,i)=>w-got[i]);return {customerCents,applicationFeeCents,remittanceReturnCents};
}
