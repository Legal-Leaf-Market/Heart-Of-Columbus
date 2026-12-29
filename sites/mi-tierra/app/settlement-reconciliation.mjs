// Pure, read-only pilot contract. No payment API, bank write or GL posting.
// Upstream must authenticate/verify source records before invoking this adapter.
// Amounts in whole USD cents; no customer data or card details.
const MAX=100_000_000;
const cent=(n)=>Number.isSafeInteger(n)&&n>=0&&n<=MAX;
const ref=(v)=>typeof v==='string'&&/^[a-zA-Z0-9:_-]{1,80}$/.test(v);
const uuid=(v)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const fail=(s)=>{throw new Error(s);};
const sum=(ns)=>{const n=ns.reduce((a,b)=>a+b,0);if(!Number.isSafeInteger(n)||n>MAX)fail('Amount outside pilot range');return n;};

// One delivery. Ledger posting and close-period corrections remain in the ERP.
// Inputs are trusted server-side evidence, not checkout/browser payloads.
// Receipts contain allocations to a single order; a remittance can have
// multiple allocations, but requires a stable unique allocation identity.
export function reconcileSettlement({orderId,merchantId,quote,collection,delivery=null,receipts=[],payouts=[],exception=null}){
 if(!uuid(orderId)||!ref(merchantId)||quote?.currency!=='USD'||!ref(quote.version))fail('Invalid order scope or quote');
 const {driverFeeCents,tipCents,hocFeeCents}=quote;
 if(![driverFeeCents,tipCents,hocFeeCents].every(cent)||driverFeeCents<600||driverFeeCents>2000||hocFeeCents!==100)fail('Invalid fee allocation');
 const driverTotal=sum([driverFeeCents,tipCents]), total=sum([driverTotal,hocFeeCents]);
 if(!Array.isArray(receipts)||!Array.isArray(payouts))fail('Invalid evidence lists');
 const base={sourceRef:'hoc:delivery:'+orderId,sourceId:orderId,merchantId,quoteVersion:quote.version,currency:'USD',driverFeeCents,tipCents,hocFeeCents};
 // Refunds, disputes, fee deductions and adjustments cannot be silently
 // netted against a driver or platform. Route to the review workflow.
 if(exception!==null){
  if(!['refund','dispute','fee_deduction','amount_mismatch','adjustment'].includes(exception?.kind)||!ref(exception?.evidenceId))fail('Invalid exception evidence');
  return {...base,status:'review_required',exceptionKind:exception.kind,evidenceId:exception.evidenceId,postingEligible:false};
 }
 if(collection===null){
  if(delivery!==null||receipts.length||payouts.length)fail('Evidence without verified collection');
  return {...base,status:'awaiting_collection',postingEligible:false};
 }
 const matches=(x)=>x?.orderId===orderId&&x?.merchantId===merchantId&&x?.currency==='USD';
 if(!matches(collection)||!ref(collection.evidenceId)||collection.quoteVersion!==quote.version||collection.driverFeeCents!==driverFeeCents||collection.tipCents!==tipCents||collection.hocFeeCents!==hocFeeCents||!['stripe_direct','merchant_pos','shopify'].includes(collection.adapter)||collection.status!=='verified_paid')fail('Unverified or mismatched collection');
 const ids=new Set(), receiptRefs=new Set(), payoutRefs=new Set();
 const evidence=(x)=>{if(!matches(x)||!ref(x.allocationId)||ids.has(x.allocationId)||!ref(x.evidenceId)||x.status!=='verified'||!cent(x.cents)||x.cents===0)fail('Invalid or duplicate allocation evidence');ids.add(x.allocationId);};
 for(const r of receipts){
  evidence(r);
  if(receiptRefs.has(r.evidenceId))fail('Duplicate receipt evidence for order');receiptRefs.add(r.evidenceId);
  // Stripe fee record is evidence of processor-side HOC funds, not a bank deposit.
  if(!['stripe_fee_credit','merchant_remittance'].includes(r.kind)||r.kind!==(collection.adapter==='stripe_direct'?'stripe_fee_credit':'merchant_remittance'))fail('Receipt rail mismatch');
 }
 const funded=sum(receipts.map(r=>r.cents));
 if(funded>total)fail('Excess receipts require review');
 if(delivery!==null&&(!matches(delivery)||!uuid(delivery.driverId)||!ref(delivery.evidenceId)||delivery.status!=='completed'))fail('Invalid completion evidence');
 for(const p of payouts){
  evidence(p);
  if(payoutRefs.has(p.evidenceId))fail('Duplicate payout evidence for order');payoutRefs.add(p.evidenceId);
  if(delivery===null||p.driverId!==delivery.driverId||p.kind!=='driver_payment')fail('Payout without completed assigned delivery');
  if(!cent(p.driverFeeCents)||!cent(p.tipCents)||sum([p.driverFeeCents,p.tipCents])!==p.cents)fail('Payout components mismatch');
 }
 const paidFee=sum(payouts.map(p=>p.driverFeeCents)),paidTip=sum(payouts.map(p=>p.tipCents));
 if(paidFee>driverFeeCents||paidTip>tipCents)fail('Excess component payout');
 const paid=sum([paidFee,paidTip]);
 // Flag payouts beyond verified total allocations; not proof of funding or cash availability.
 // A separate bank reconciliation and component allocation are required.
 const complete=delivery!==null;
 return {...base,status:complete?'completed':'collected_not_completed',postingEligible:false,
  collectionEvidenceId:collection.evidenceId,deliveryEvidenceId:delivery?.evidenceId??null,driverId:delivery?.driverId??null,
  driverFeesCollectedCents:driverFeeCents,tipsCollectedCents:tipCents,platformFeesCollectedCents:hocFeeCents,
  processorOrMerchantFundsVerifiedCents:funded,
  unremittedAllocationCents:total-funded, // this is not necessarily a legally enforceable receivable
  unallocatedDriverFundsCents:complete?0:driverTotal,deferredPlatformFeeCents:complete?0:hocFeeCents,
  earnedPlatformFeeCents:complete?hocFeeCents:0,
  driverFeePayableCents:complete?driverFeeCents-paidFee:0,tipPayableCents:complete?tipCents-paidTip:0,
  driverPaidCents:paid,payoutExceedsVerifiedAllocationCents:Math.max(0,paid-funded),
  receiptAllocationIds:receipts.map(r=>r.allocationId),payoutAllocationIds:payouts.map(p=>p.allocationId)};
}

// Validate a complete batch for duplicates before returning any records.
// Global uniqueness across future batches and bank split reconciliation are
// persistence-layer duties; this function does not claim to enforce them.
export function reconcileSettlementBatch(orders){
 if(!Array.isArray(orders))fail('Invalid batch');
 const orderIds=new Set(),allocationIds=new Set(),out=[];
 for(const order of orders){
  if(orderIds.has(order?.orderId))fail('Duplicate delivery source');
  orderIds.add(order?.orderId);
  for(const x of [...(order?.receipts??[]),...(order?.payouts??[])]){
   if(!ref(x?.allocationId)||allocationIds.has(x.allocationId))fail('Duplicate batch allocation');
   allocationIds.add(x.allocationId);
  }
  out.push(reconcileSettlement(order));
 }
 return out;
}
