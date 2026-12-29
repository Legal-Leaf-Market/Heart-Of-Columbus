// DRAFT, wired to nothing. Pure rules for who delivers one order and where each cent goes.
// Every input must come from verified server records, never from a browser. See FULFILLMENT-MODE.md.
export const MODES=Object.freeze(['HOC_DRIVER','MERCHANT_DRIVER']);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(x),cents=x=>Number.isSafeInteger(x)&&x>=0&&x<=100_000_000;
const no=reason=>({mode:null,reason});
// Runs when the price is made, before checkout. A hybrid merchant must have said yes for this
// quote, and that yes must still be good. No answer is never read as a yes.
export function resolveFulfillment({policy,quoteId,merchantId,productClass,hocDriverReady,merchantYes,now}){
 if(!id(quoteId)||!id(merchantId)||!Number.isSafeInteger(now))throw Error('Invalid quote');
 if(!['HOC_POOL','MERCHANT_IN_HOUSE','MERCHANT_HYBRID'].includes(policy))throw Error('Unknown merchant policy');
 if(productClass!=='ordinary')return no('product_not_cleared');
 const own=merchantYes?.quoteId===quoteId&&merchantYes.merchantId===merchantId&&Number.isSafeInteger(merchantYes.expiresAt)&&merchantYes.expiresAt>now;
 if(policy!=='HOC_POOL'&&own)return {mode:'MERCHANT_DRIVER',reason:'merchant_accepted'};
 if(policy==='MERCHANT_IN_HOUSE')return no('merchant_driver_unavailable');
 return hocDriverReady===true?{mode:'HOC_DRIVER',reason:policy==='HOC_POOL'?'pool':'merchant_declined_or_silent'}:no('no_driver_available');
}
// The frozen record a customer pays against. It can never be edited, only replaced by a new quote.
export function snapshot(x){
 if(!id(x.orderId)||!id(x.merchantId)||!id(x.quoteId)||!MODES.includes(x.mode)||![x.foodCents,x.taxCents,x.deliveryCents,x.tipCents].every(cents)||x.foodCents===0||![0,100].includes(x.platformFeeCents))throw Error('Invalid order record');
 const {orderId,merchantId,quoteId,mode,foodCents,taxCents,deliveryCents,tipCents,platformFeeCents}=x;
 return Object.freeze({orderId,merchantId,quoteId,mode,foodCents,taxCents,deliveryCents,tipCents,platformFeeCents,totalCents:foodCents+taxCents+deliveryCents+tipCents+platformFeeCents});
}
// The merchant's account always makes the charge. HOC only ever receives applicationFeeCents.
// merchantDriverTipCents is money in the merchant's account that the merchant owes its driver.
export function allocate(s){
 const hoc=s.mode==='HOC_DRIVER',a={applicationFeeCents:s.platformFeeCents+(hoc?s.deliveryCents+s.tipCents:0),hocPlatformCents:s.platformFeeCents,hocDriverFeeCents:hoc?s.deliveryCents:0,hocDriverTipCents:hoc?s.tipCents:0,merchantSaleCents:s.foodCents+s.taxCents,merchantDeliveryCents:hoc?0:s.deliveryCents,merchantDriverTipCents:hoc?0:s.tipCents};
 if(a.hocPlatformCents+a.hocDriverFeeCents+a.hocDriverTipCents+a.merchantSaleCents+a.merchantDeliveryCents+a.merchantDriverTipCents!==s.totalCents||a.hocPlatformCents+a.hocDriverFeeCents+a.hocDriverTipCents!==a.applicationFeeCents)throw Error('Money does not add up');
 return a;
}
// What a finished delivery creates. A merchant driver never creates HOC driver pay.
export function driverEarning(s,done,existing=null){
 if(done?.orderId!==s.orderId||done.merchantId!==s.merchantId||done.status!=='completed'||!id(done.driverId))throw Error('Unverified delivery');
 if(s.mode==='HOC_DRIVER'?done.driverMerchantId!==null:done.driverMerchantId!==s.merchantId)throw Error('Driver does not match the paid order');
 if(s.mode==='MERCHANT_DRIVER')return null;
 if(existing){if(existing.orderId!==s.orderId||existing.driverId!==done.driverId)throw Error('Order already has a driver earning');return existing}
 const a=allocate(s);return {orderId:s.orderId,driverId:done.driverId,feeCents:a.hocDriverFeeCents,tipCents:a.hocDriverTipCents};
}
// Amounts still to move, given what the provider shows already moved. A retry after success moves
// nothing. Full refunds after delivery have no agreed payer yet, so they stop for a person.
export function refundPlan(s,kind,{delivered=false,customerRefunded=0,feeRefunded=0}={}){
 if(typeof delivered!=='boolean'||!cents(customerRefunded)||!cents(feeRefunded))throw Error('Invalid refund state');
 const a=allocate(s);let customer,fee;
 if(kind==='tip'){customer=s.tipCents;fee=a.hocDriverTipCents}
 else if(kind==='full'){if(delivered)return {hold:'policy_needed_after_delivery'};customer=s.totalCents;fee=a.applicationFeeCents}
 else throw Error('Unknown refund');
 if(customerRefunded>s.totalCents||feeRefunded>a.applicationFeeCents)throw Error('Provider shows more refunded than paid');
 // A tip refund after some other refund cannot be told apart by amount alone.
 if(kind==='tip'&&(![0,customer].includes(customerRefunded)||![0,fee].includes(feeRefunded)))return {hold:'mixed_refunds_need_review'};
 return {customerCents:customer-customerRefunded,applicationFeeCents:fee-feeRefunded,merchantBearsCents:customer-fee};
}
// Changing who delivers after payment would move money the customer already approved.
export function changeMode(s,mode,{paid}){
 if(!MODES.includes(mode))throw Error('Unknown mode');
 if(mode===s.mode)return {action:'keep'};
 return paid===false?{action:'new_quote'}:{action:'hold',reason:'refund_and_new_quote_or_approved_policy'};
}
