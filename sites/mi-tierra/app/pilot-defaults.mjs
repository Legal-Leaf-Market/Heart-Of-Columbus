// DRAFT, wired to nothing. The owner's five PROPOSED pilot defaults, for tests only. They are not
// signed merchant terms, legal or tax advice, or permission to take a live payment. No answer here
// switches anything on. The caller must read every record from the database, as in fulfillment-mode.
import {checkSettlement,collect,freezeTerms} from './fulfillment-mode.mjs';
export const STATUS='PROPOSED';
const need=(ok,why)=>{if(!ok)throw Error(why)},id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(x),cents=x=>Number.isSafeInteger(x)&&x>=0;
const month=x=>typeof x==='string'&&/^20\d\d-(0[1-9]|1[0-2])$/.test(x),before=m=>{const [y,n]=m.split('-').map(Number);return n===1?`${y-1}-12`:`${y}-${String(n-1).padStart(2,'0')}`};
const same=(t,x)=>!!x&&x.orderId===t.orderId&&x.merchantId===t.merchantId&&x.quoteVersion===t.quoteVersion,order=t=>need(freezeTerms(t).totalCents===t.totalCents,'Invalid order terms');
const signed=(x,merchantId,kind)=>!!x&&x.merchantId===merchantId&&x.kind===kind&&x.signed===true&&id(x.documentId);

// 1 and 3. Which routes a merchant could use. An empty list of reasons means a person may decide.
// Overflow funding is checked again for each order by recordFulfillment, before any HOC driver.
export function routeBlocks(policy,{merchantId,today,tipCommitment=null,tipReport=null}={}){
 need(['HOC_POOL','MERCHANT_IN_HOUSE','MERCHANT_HYBRID'].includes(policy)&&id(merchantId)&&month(today),'Invalid route check');if(policy==='HOC_POOL')return [];
 const no=[];if(today<='2027-01')no.push('HOC drivers only through January 2027');if(!signed(tipCommitment,merchantId,'driver_tips'))no.push('No signed driver tip commitment');
 const r=tipReport;if(!(r&&r.merchantId===merchantId&&r.month===before(today)&&r.checked===true&&id(r.reportId)&&[r.orders,r.tipsOwedCents,r.tipsPaidCents].every(cents)&&r.tipsPaidCents===r.tipsOwedCents&&(r.orders>0||r.tipsOwedCents===0)))no.push('No checked tip report for last month');return no;
}
// 2. After delivery. The customer refund never waits for blame. Driver pay never changes here.
const CAUSES=['items','delivery','platform','unknown'];
export function refundAfterDelivery(t,settlement,{refundCents,alreadyRefundedCents,feeAlreadyReturnedCents,cause,causeEvidenceId=null}){
 order(t);need(settlement,'Order is not settled');checkSettlement(t,settlement);
 const feeMax=collect(t).applicationFeeCents;need([refundCents,alreadyRefundedCents,feeAlreadyReturnedCents].every(cents)&&refundCents>0&&alreadyRefundedCents+refundCents<=t.totalCents&&feeAlreadyReturnedCents<=Math.min(feeMax,alreadyRefundedCents),'Refund is more than was paid');
 need(CAUSES.includes(cause)&&(cause==='unknown'||id(causeEvidenceId)),'Document the cause, or mark it unknown');
 const paidBy=cause==='unknown'?'REVIEW':cause==='platform'||(cause==='delivery'&&settlement.mode==='HOC_DRIVER')?'HOC':'MERCHANT',back=paidBy==='HOC'?Math.min(refundCents,feeMax-feeAlreadyReturnedCents):0;
 return {customerCents:refundCents,refundNow:true,paidBy,hocFeeReturnCents:back,hocOwesMerchantCents:paidBy==='HOC'?refundCents-back:paidBy==='REVIEW'?null:0,
  driverKeepsCents:settlement.hocDriverFeeCents+settlement.hocDriverTipCents+settlement.merchantDriverTipCents,driverClawbackCents:0};
}
// Suspicion does nothing. Confirmed fraud only tells a person the most that could be recovered.
export function fraudOutcome(t,settlement,review){
 order(t);checkSettlement(t,settlement);const keep={action:'none',recoverableUpToCents:0};if(!review||review.status!=='confirmed')return keep;
 need(same(t,review)&&review.driverId===settlement.driverId&&id(review.reviewId)&&id(review.evidenceId)&&id(review.reviewerId)&&review.reviewerId!==settlement.driverId&&review.driverHeard===true,'Fraud review is incomplete');
 return {action:'person_decides',recoverableUpToCents:settlement.hocDriverFeeCents+settlement.hocDriverTipCents};
}
// 4. One order against what the provider really did. An unknown fee is missing, never estimated.
export function reconcile(t,actual,agreement){
 order(t);need(same(t,actual)&&[actual.chargedCents,actual.applicationFeeCents].every(cents),'Payment record is from another order');
 const problems=[],due=collect(t);if(!signed(agreement,t.merchantId,'processing_fees'))problems.push('No signed processing fee agreement');
 if(actual.chargedCents!==t.totalCents)problems.push('Charge does not match the order');if(actual.applicationFeeCents!==due.applicationFeeCents)problems.push('HOC received the wrong amount');
 const fee=cents(actual.processingFeeCents)?actual.processingFeeCents:null;if(fee===null)problems.push('Processing fee not known yet');
 const expected=fee===null?null:t.totalCents-due.applicationFeeCents-fee;if(!Number.isSafeInteger(actual.merchantNetCents))problems.push('Merchant net not known yet');else if(expected!==null&&actual.merchantNetCents!==expected)problems.push('Merchant net has an unexplained difference');
 return {reconciled:!problems.length,problems,hocCommissionCents:0,processingFeeCents:fee,expectedMerchantNetCents:expected,
  lines:{itemCents:t.itemCents,taxCents:t.taxCents,merchantHoldsDeliveryCents:due.merchantHoldsDeliveryCents,merchantHoldsTipCents:due.merchantHoldsTipCents}};
}
// 5. Merchant owned payments first. Live HOC Pay is always refused here.
export const READY_CHECKS=Object.freeze(['signedTerms','menuConfirmed','pickupConfirmed','hoursConfirmed','taxConfirmed','paymentTested','staffAccessTested','refundTested','practiceOrderDone','driversPracticed']);
export function paymentPath({merchantId,path,mode,checks}){
 need(id(merchantId)&&['MERCHANT_OWNED','HOC_PAY'].includes(path)&&['sandbox','live'].includes(mode),'Invalid payment path');
 if(path==='HOC_PAY')return mode==='sandbox'?{state:'sandbox_only',missing:[]}:{state:'refused',missing:['Separate owner approval']};
 const missing=READY_CHECKS.filter(k=>{const c=checks?.[k];return !(c&&c.merchantId===merchantId&&c.passed===true&&id(c.evidenceId)&&c.source==='confirmed')});
 return {state:missing.length?'not_ready':'ready_for_owner_decision',missing};
}
