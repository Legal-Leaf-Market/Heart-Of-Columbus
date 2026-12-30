// All monetary amounts are integer cents. Driver compensation is pass-through,
// not HOC fee revenue. Shared platform costs are not allocated to merchants.
// A cost that says neither real nor test makes the contribution unknown (null), never a guess.
export function summarizeNetwork(report){
 const merchants=report.merchants.map(m=>({...m,tip_cents:m.tip_cents??0,refund_cost_cents:m.refund_cost_cents??0,unclassified_cost_cents:m.unclassified_cost_cents??0}))
  .map(m=>({...m,contribution_cents:m.unclassified_cost_cents?null:m.hoc_cents-m.refund_cost_cents-m.cost_cents}));
 const sum=k=>merchants.reduce((t,m)=>t+(m[k]??0),0),shared=mode=>report.costs.filter(c=>c.merchant_id===null&&(c.mode??'real')===mode).reduce((t,c)=>t+c.cents,0);
 const t={orders:sum('orders'),active_orders:sum('active_orders'),driver_cents:sum('driver_cents'),tip_cents:sum('tip_cents'),hoc_cents:sum('hoc_cents'),refund_cost_cents:sum('refund_cost_cents'),direct_cost_cents:sum('cost_cents')};
 const shared_cost_cents=shared('real'),unclassified_cost_cents=sum('unclassified_cost_cents')+shared('unclassified');
 return {merchants,totals:{...t,shared_cost_cents,unclassified_cost_cents,contribution_cents:unclassified_cost_cents?null:t.hoc_cents-t.refund_cost_cents-t.direct_cost_cents-shared_cost_cents}};
}
export function centsFromInput(value){
 if(!/^\d{1,7}(\.\d{1,2})?$/.test(value))throw Error('Enter a positive amount with up to two decimal places.');
 const [d,c='']=value.split('.'),n=Number(d)*100+Number(c.padEnd(2,'0'));
 if(!Number.isSafeInteger(n)||n<1||n>100000000)throw Error('Amount must be between $0.01 and $1,000,000.');
 return n;
}
export function columbusToday(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Indiana/Indianapolis',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const v=type=>parts.find(x=>x.type===type).value;
 return v('year')+'-'+v('month')+'-'+v('day');
}

// Crossroads Books sourceRef/sourceId + whole-cent convention. This validates
// read-only source data, not journal postings or a claim of cash settlement.
export function reconcileDriverSource(raw, source){
 if(source?.version!==2||source.currency!=='USD'||source.basis!=='earned_not_paid'||![source.sources,source.drivers,source.refundCosts].every(Array.isArray))throw Error('Invalid earnings source.');
 const cent=n=>Number.isSafeInteger(n)&&n>=0;
 const ids=new Set(),byDriver=new Map(),byMerchant=new Map();
 const merchant=id=>{if(!byMerchant.has(id))byMerchant.set(id,{orders:0,driver:0,tip:0,hoc:0,refund:0,off:0});return byMerchant.get(id)};
 for(const row of source.sources){
  if(!row.sourceId||row.sourceRef!=='hoc:delivery:'+row.sourceId||ids.has(row.sourceRef)||!row.driverId||!row.merchantId||![row.driverFeeCents,row.driverTipCents,row.driverEarnedCents,row.hocEarnedCents].every(cent))throw Error('Invalid or duplicate earnings reference.');
  if(row.driverEarnedCents!==row.driverFeeCents+row.driverTipCents)throw Error('Driver fee and tip do not add up.');
  // Every cent owed to a driver or earned by HOC came from the merchant's debt, a card payment, or
  // a refund HOC covered. A tip can only come from the ledger.
  if(row.inLedger===true?![row.merchantOwesCents,row.collectedCents,row.refundedBeforeCents].every(cent)||row.merchantOwesCents+row.collectedCents+row.refundedBeforeCents!==row.driverEarnedCents+row.hocEarnedCents
   :row.inLedger!==false||row.driverTipCents!==0||[row.merchantOwesCents,row.collectedCents,row.refundedBeforeCents].some(v=>v!==null))throw Error('Ledger does not match earnings.');
  ids.add(row.sourceRef);
  const d=byDriver.get(row.driverId)??{orders:0,fee:0,tip:0};d.orders++;d.fee+=row.driverFeeCents;d.tip+=row.driverTipCents;byDriver.set(row.driverId,d);
  const m=merchant(row.merchantId);m.orders++;m.driver+=row.driverFeeCents;m.tip+=row.driverTipCents;m.hoc+=row.hocEarnedCents;if(!row.inLedger)m.off++;
 }
 for(const row of source.refundCosts){
  if(!row.sourceRef?.startsWith('hoc:refund:')||ids.has(row.sourceRef)||!row.merchantId||![row.feeCents,row.tipCents].every(Number.isSafeInteger))throw Error('Invalid or duplicate refund reference.');
  ids.add(row.sourceRef);merchant(row.merchantId).refund+=row.feeCents+row.tipCents;
 }
 for(const d of source.drivers){
  const expected=byDriver.get(d.driver_id);
  if(!expected||!cent(expected.fee+expected.tip)||expected.orders!==d.orders||expected.fee!==d.fee_cents||expected.tip!==d.tip_cents||expected.fee+expected.tip!==d.earned_cents)throw Error('Driver earnings do not reconcile.');
  byDriver.delete(d.driver_id);
 }
 for(const m of raw.merchants){
  const e=merchant(m.merchant_id);
  if(e.orders!==m.orders||e.driver!==m.driver_cents||e.tip!==(m.tip_cents??0)||e.hoc!==m.hoc_cents||e.refund!==(m.refund_cost_cents??0)||e.off!==(m.off_ledger_orders??0))throw Error('Merchant earnings changed. Refresh both reports.');
  byMerchant.delete(m.merchant_id);
 }
 if(byDriver.size||byMerchant.size)throw Error('Missing earnings dimension.');
 return source;
}
// One shop's account must add up before it is shown.
export function checkShopAccount(raw,merchant){
 const cent=n=>Number.isSafeInteger(n)&&n>=0;
 if(raw?.merchant!==merchant||![raw.weeks,raw.deliveries,raw.payments].every(Array.isArray)||![raw.delivered_cents,raw.paid_cents,raw.owes_now_cents,raw.not_in_ledger].every(cent))throw Error('Shop account unavailable.');
 const sum=(rows,k)=>rows.reduce((t,r)=>t+r[k],0);
 if(raw.delivered_cents-raw.paid_cents!==raw.owes_now_cents||sum(raw.weeks,'owed_cents')!==raw.delivered_cents||sum(raw.payments.filter(p=>!p.voided),'cents')!==raw.paid_cents
  ||raw.deliveries.some(d=>d.driver_fee_cents+d.tip_cents+d.hoc_fee_cents!==d.owed_cents))throw Error('Shop account does not add up.');
 return raw;
}
