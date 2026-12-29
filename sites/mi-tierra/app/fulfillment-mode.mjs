// DRAFT, wired to nothing. Adds order records around the draft hybrid rule in PR 259: price and
// funding terms freeze before checkout, the actual driver type is recorded before each assignment,
// and only the final eligible driver is paid. Every saved record passed back in is checked against
// the order it is used for. That catches mix ups, not forgery: the caller must still read these
// records from the database under the order's row lock.
export const POLICIES=Object.freeze(['HOC_POOL','MERCHANT_IN_HOUSE','MERCHANT_HYBRID']);
const MODES={HOC_POOL:['HOC_DRIVER'],MERCHANT_IN_HOUSE:['MERCHANT_DRIVER'],MERCHANT_HYBRID:['MERCHANT_DRIVER','HOC_DRIVER']};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(x),cents=x=>Number.isSafeInteger(x)&&x>=0&&x<=100_000_000,time=x=>Number.isSafeInteger(x)&&x>=0;
const need=(ok,why)=>{if(!ok)throw Error(why)};
const same=(t,x)=>!!x&&x.orderId===t.orderId&&x.merchantId===t.merchantId&&x.quoteVersion===t.quoteVersion;
const bind=t=>({orderId:t.orderId,merchantId:t.merchantId,quoteVersion:t.quoteVersion});
// Never edited after this. The customer's price is the same whoever ends up delivering.
export function freezeTerms(x){
 const {orderId,merchantId,quoteVersion,policy,productClass,itemCents,taxCents,deliveryCents,tipCents,platformFeeCents,priorityMs=240000}=x??{};
 need([orderId,merchantId,quoteVersion].every(id)&&POLICIES.includes(policy)&&productClass==='ordinary'&&[itemCents,taxCents,deliveryCents,tipCents].every(cents)&&itemCents>0&&platformFeeCents===100&&Number.isInteger(priorityMs)&&priorityMs>=180000&&priorityMs<=300000,'Invalid order terms');
 return Object.freeze({orderId,merchantId,quoteVersion,policy,productClass,itemCents,taxCents,deliveryCents,tipCents,platformFeeCents,priorityMs,totalCents:itemCents+taxCents+deliveryCents+tipCents+platformFeeCents});
}
const checkTerms=t=>need(freezeTerms(t).totalCents===t.totalCents,'Invalid order terms');
// Owner decision, December 29, 2026: the customer pays a flat $1 HOC fee as its own line, once per
// order, whoever drives. HOC takes nothing from item sales. The lines always add up to the total.
export function customerLines(t){checkTerms(t);return [['Items',t.itemCents],['Tax',t.taxCents],['Delivery fee',t.deliveryCents],['Heart of Columbus fee',t.platformFeeCents],['Tip',t.tipCents]].map(([label,cents])=>({label,cents}))}
// At checkout. The merchant's own account makes the whole charge. HOC gets applicationFeeCents.
export function collect(t){checkTerms(t);const pool=t.policy==='HOC_POOL',rest=t.deliveryCents+t.tipCents;return {applicationFeeCents:t.platformFeeCents+(pool?rest:0),merchantItemCents:t.itemCents,merchantTaxCents:t.taxCents,merchantHoldsDeliveryCents:pool?0:t.deliveryCents,merchantHoldsTipCents:pool?0:t.tipCents}}
// Refund facts for this order, read from the providers. Anything but no refund, or one finished tip
// refund, stops for a person.
function tipOwed(t,r){
 need(same(t,r)&&[r.tipRefundedCents,r.otherRefundedCents,r.feeReturnedCents,r.remittanceReturnedCents].every(cents),'Refund state is missing or from another order');
 const back=r.tipRefundedCents;need(r.otherRefundedCents===0&&(back===0||back===t.tipCents)&&r.feeReturnedCents===(t.policy==='HOC_POOL'?back:0)&&(back>0||r.remittanceReturnedCents===0),'Refund needs review');
 return t.tipCents-back;
}
// The merchant paid HOC exactly this order's delivery fee and tip. If the tip was already refunded
// when it paid, then the delivery fee alone.
function checkFunding(t,r,owed){
 need(t.policy==='MERCHANT_HYBRID'&&same(t,r)&&r.verified===true&&id(r.evidenceId)&&r.deliveryCents===t.deliveryCents&&(r.tipCents===t.tipCents||r.tipCents===owed),'Overflow is not funded');
}
function checkHistory(t,history){
 checkTerms(t);need(Array.isArray(history),'Assignment history is missing');
 history.forEach((h,i)=>need(same(t,h)&&h.attempt===i+1&&MODES[t.policy].includes(h.mode)&&time(h.recordedAt)&&(i===0||h.recordedAt>=history[i-1].recordedAt)
  &&(t.policy==='MERCHANT_HYBRID'&&h.mode==='HOC_DRIVER'?id(h.remittanceId):h.remittanceId===null),'Assignment history does not match this order'));
}
// Written before a driver is assigned, one row per attempt, never changed. evidenceOrderId is the
// order that already used this funding evidence, or null. It must be looked up, never left out.
export function recordFulfillment(t,history,{attempt,mode,now,paidVerified,refunds,merchantOffer,remittance,evidenceOrderId}){
 checkHistory(t,history);need(paidVerified===true,'Order is not paid');need(time(now)&&Number.isInteger(attempt)&&['HOC_DRIVER','MERCHANT_DRIVER'].includes(mode),'Invalid assignment');
 need(MODES[t.policy].includes(mode),'Driver type not allowed');const owed=tipOwed(t,refunds),last=history.at(-1);
 if(last?.attempt===attempt){need(last.mode===mode,'Driver type already recorded for this attempt');return history}
 need(attempt===history.length+1,'Attempt out of order');need(!last||now>=last.recordedAt,'Clock went backwards');let remittanceId=null;
 if(t.policy==='MERCHANT_HYBRID'&&mode==='HOC_DRIVER'){
  need(same(t,merchantOffer)&&merchantOffer.attempt===attempt&&time(merchantOffer.publishedAt)&&(!last||merchantOffer.publishedAt>=last.recordedAt)&&now-merchantOffer.publishedAt>=t.priorityMs,'Merchant drivers still come first');
  checkFunding(t,remittance,owed);need(evidenceOrderId===null||evidenceOrderId===t.orderId,'Funding evidence was used for another order');
  const earlier=history.find(h=>h.remittanceId);need(!earlier||earlier.remittanceId===remittance.evidenceId,'Order was already funded by other evidence');remittanceId=remittance.evidenceId;
 }
 return Object.freeze([...history,Object.freeze({...bind(t),attempt,mode,recordedAt:now,remittanceId})]);
}
export const checkSettlement=(t,s)=>{const hoc=s?.mode==='HOC_DRIVER';need(same(t,s)&&MODES[t.policy].includes(s.mode)&&id(s.driverId)&&id(s.completionId)&&Number.isInteger(s.attempt)&&s.hocPlatformCents===t.platformFeeCents&&s.merchantItemCents===t.itemCents&&s.merchantTaxCents===t.taxCents&&s.hocDriverFeeCents===(hoc?t.deliveryCents:0)&&s.merchantDeliveryCents===(hoc?0:t.deliveryCents)&&[0,t.tipCents].includes(hoc?s.hocDriverTipCents:s.merchantDriverTipCents)&&(hoc?s.merchantDriverTipCents:s.hocDriverTipCents)===0&&cents(s.remittanceToReturnCents)&&s.remittanceToReturnCents<=t.deliveryCents+t.tipCents&&(!hoc||s.remittanceToReturnCents===0),'Saved settlement does not match this order')};
// Pays the driver who finished the final attempt, once. A tip refunded first is not paid again.
// existing is the order's saved settlement or null, and must be looked up, never left out.
export function settle(t,history,done,{existing,refunds,remittance=null}={}){
 checkHistory(t,history);const last=history.at(-1);
 need(last&&same(t,done)&&done.status==='completed'&&done.attempt===last.attempt&&id(done.driverId)&&id(done.evidenceId)&&time(done.completedAt)&&done.completedAt>=last.recordedAt,'Not the final verified delivery');
 const hoc=last.mode==='HOC_DRIVER';need(done.driverMerchantId===(hoc?null:t.merchantId),'Driver does not match the recorded type');need(existing!==undefined,'Look up the saved settlement first');
 if(existing!==null){checkSettlement(t,existing);need(existing.driverId===done.driverId&&existing.attempt===done.attempt&&existing.mode===last.mode&&existing.completionId===done.evidenceId,'Order is already settled');return existing}
 const owed=tipOwed(t,refunds),funding=history.find(h=>h.remittanceId)?.remittanceId??null;let held=0;
 // Funding that was recorded must be shown, and funding that is shown must be accounted for.
 if(funding||remittance){checkFunding(t,remittance,owed);need(!funding||funding===remittance.evidenceId,'Funding evidence changed');held=remittance.deliveryCents+remittance.tipCents-refunds.remittanceReturnedCents;need(held===t.deliveryCents+owed,'Overflow funding needs review')}
 else need(refunds.remittanceReturnedCents===0,'Overflow funding needs review');
 return Object.freeze({...bind(t),attempt:done.attempt,driverId:done.driverId,completionId:done.evidenceId,mode:last.mode,hocPlatformCents:t.platformFeeCents,merchantItemCents:t.itemCents,merchantTaxCents:t.taxCents,hocDriverFeeCents:hoc?t.deliveryCents:0,hocDriverTipCents:hoc?owed:0,merchantDeliveryCents:hoc?0:t.deliveryCents,merchantDriverTipCents:hoc?0:owed,remittanceToReturnCents:hoc?0:held});
}
// What still has to move, given what the providers show already moved. Safe to ask again.
export function refundPlan(t,kind,{settlement,remittance=null,customerRefunded=0,feeRefunded=0,remittanceReturned=0}={}){
 checkTerms(t);need([customerRefunded,feeRefunded,remittanceReturned].every(cents)&&['tip','full'].includes(kind),'Invalid refund');need(settlement!==undefined,'Look up the saved settlement first');
 // The payment draft already defines a tip refund after an HOC pool delivery. The rest is undecided.
 if(settlement!==null){checkSettlement(t,settlement);if(kind!=='tip'||t.policy!=='HOC_POOL')return {hold:'policy_needed_after_delivery'}}
 if(remittance!==null)try{checkFunding(t,remittance,t.tipCents)}catch{return {hold:'funding_needs_review'}}
 const pool=t.policy==='HOC_POOL',tip=kind==='tip';
 const want=[tip?t.tipCents:t.totalCents,tip?(pool?t.tipCents:0):collect(t).applicationFeeCents,remittance?(tip?t.tipCents:t.deliveryCents+t.tipCents):0],got=[customerRefunded,feeRefunded,remittanceReturned];
 if(got.some((g,i)=>g!==0&&g!==want[i]))return {hold:'mixed_refunds_need_review'};
 const [customerCents,applicationFeeCents,remittanceReturnCents]=want.map((w,i)=>w-got[i]);return {customerCents,applicationFeeCents,remittanceReturnCents};
}
