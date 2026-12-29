// Draft pure server-side policy. Not wired to dispatch or payment endpoints.
// Caller must supply verified private DB facts, NOT client fields or clock.
export const DISPATCH_MODES=Object.freeze(['HOC_POOL','MERCHANT_IN_HOUSE','MERCHANT_HYBRID']);
export const OVERFLOW_DEFAULT_MS=240000;
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(x);
const cents=x=>Number.isSafeInteger(x)&&x>=0&&x<=100_000_000;
const time=x=>Number.isSafeInteger(x)&&x>=0;
const kind=x=>['ordinary','restricted','unclassified'].includes(x);
const hold=reason=>({audience:'NONE',reason});
function valid(order){
 if(!order||!id(order.orderId)||!id(order.merchantId)||!id(order.quoteVersion)||!DISPATCH_MODES.includes(order.dispatchMode)||!kind(order.productClass)||typeof order.inHouseOnly!=='boolean'||!cents(order.deliveryFeeCents)||!cents(order.tipCents)||order.hocFeeCents!==100)throw Error('Invalid immutable dispatch snapshot');
 if(order.productClass!=='ordinary'&&!order.inHouseOnly)throw Error('Restricted or unclassified requires in-house-only');
 if(order.dispatchMode!=='MERCHANT_IN_HOUSE'&&(order.deliveryFeeCents<600||order.deliveryFeeCents>2000))throw Error('Pool-capable quote outside pilot fee range');
 return order;
}
// All initial merchant-owned (including hybrid) Stripe direct charges carry
// only the HOC fee. Hybrid overflow funding requires separate verified
// merchant agreement/allocation evidence before the shared offer is exposed.
export function paymentAllocation(order){
 valid(order);
 const pool=order.dispatchMode==='HOC_POOL';
 if(order.productClass!=='ordinary')throw Error('Restricted or unclassified checkout disabled in pilot');
 if(pool&&order.inHouseOnly)throw Error('In-house-only order cannot use pool checkout');
 return {applicationFeeCents:100+(pool?order.deliveryFeeCents+order.tipCents:0),
   merchantRetainedDeliveryCents:pool?0:order.deliveryFeeCents,merchantRetainedTipCents:pool?0:order.tipCents,
   hocPlatformFeeCents:100,overflowRequiresSeparateFunding:order.dispatchMode==='MERCHANT_HYBRID',postingEligible:false};
}
function funded(order,proof){
 return proof?.verified===true&&proof.orderId===order.orderId&&proof.merchantId===order.merchantId&&proof.quoteVersion===order.quoteVersion&&id(proof.evidenceId)&&proof.driverFeeCents===order.deliveryFeeCents&&proof.tipCents===order.tipCents;
}
export function offerAudience(order,state,serverNow){
 valid(order);
 if(!time(serverNow)||!state||!Number.isInteger(state.attempt)||state.attempt<1)throw Error('Invalid offer state');
 if(state.paidVerified!==true||state.status!=='assigned'||state.assignedDriverId!=null)return hold('not_unclaimed_paid_offer');
 if(state.routeEligible!==true)return hold('route_or_schedule_not_verified');
 // Unknown products stay blocked everywhere. Restricted products stay
 // blocked in this pilot even for merchants; no implicit permit approval.
 if(order.productClass!=='ordinary')return hold('restricted_or_unclassified_pilot_block');
 if(order.dispatchMode==='HOC_POOL')return order.inHouseOnly?hold('in_house_only'):({audience:'HOC_POOL',reason:'pool'});
 if(state.merchantDispatchEnabled!==true)return hold('merchant_dispatch_disabled');
 if(order.dispatchMode==='MERCHANT_IN_HOUSE'||order.inHouseOnly)return {audience:'MERCHANT_IN_HOUSE',merchantId:order.merchantId,reason:'exclusive'};
 const delay=state.overflowDelayMs??OVERFLOW_DEFAULT_MS;
 if(!Number.isInteger(delay)||delay<180000||delay>300000||!time(state.merchantOfferPublishedAt)||state.merchantOfferPublishedAt>serverNow||state.merchantOfferAttempt!==state.attempt)return hold('invalid_or_unpublished_merchant_offer');
 if(serverNow-state.merchantOfferPublishedAt<delay)return {audience:'MERCHANT_IN_HOUSE',merchantId:order.merchantId,reason:'merchant_priority'};
 if(state.overflowEnabled!==true||!funded(order,state.overflowFunding))return {audience:'MERCHANT_IN_HOUSE',merchantId:order.merchantId,reason:'overflow_unfunded_or_disabled'};
 return {audience:'HOC_POOL',reason:'merchant_priority_expired_and_funded'};
}
// Apply under the same row lock as claim. Notifications and list projections
// use identical audience; never infer authorization from notification possession.
export function canClaim(order,state,driver,serverNow){
 const a=offerAudience(order,state,serverNow);
 if(!id(driver?.driverId)||driver.verified!==true||driver.available!==true||driver.active!==true)return false;
 if(a.audience==='HOC_POOL')return driver.scope==='HOC_POOL'&&driver.merchantId===null;
 if(a.audience==='MERCHANT_IN_HOUSE')return driver.scope==='MERCHANT_IN_HOUSE'&&driver.merchantId===a.merchantId;
 return false;
}
// Only a verified completed claim may be used as a source candidate. This
// is allocation arithmetic, not a receivable or payroll posting.
export function completionAllocation(order,completion,overflowFunding){
 valid(order);
 if(!completion||completion.verified!==true||completion.status!=='completed'||completion.orderId!==order.orderId||completion.merchantId!==order.merchantId||completion.quoteVersion!==order.quoteVersion||!id(completion.driverId)||!id(completion.evidenceId)||completion.productClass!==order.productClass||order.productClass!=='ordinary')throw Error('Unverified completion');
 const pool=completion.scope==='HOC_POOL';
 if(pool&&(order.inHouseOnly||order.dispatchMode==='MERCHANT_IN_HOUSE'||completion.driverMerchantId!==null))throw Error('Pool not authorized');
 if(pool&&order.dispatchMode==='MERCHANT_HYBRID'&&!funded(order,overflowFunding))throw Error('Hybrid funds not verified');
 if(!pool&&(completion.scope!=='MERCHANT_IN_HOUSE'||completion.driverMerchantId!==order.merchantId||order.dispatchMode==='HOC_POOL'))throw Error('Merchant scope mismatch');
 return {hocRevenueCandidateCents:100,hocDriverFeePayableCandidateCents:pool?order.deliveryFeeCents:0,hocTipPayableCandidateCents:pool?order.tipCents:0,
  merchantDeliveryAllocationCents:pool?0:order.deliveryFeeCents,merchantTipAllocationCents:pool?0:order.tipCents,
  sourceRef:'hoc:delivery:'+order.orderId,evidenceId:completion.evidenceId,postingEligible:false};
}
