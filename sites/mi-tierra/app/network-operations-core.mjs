// All monetary amounts are integer cents. Driver compensation is pass-through,
// not HOC fee revenue. Shared platform costs are not allocated to merchants.
export function summarizeNetwork(report){
 const merchants=report.merchants.map(m=>({...m,contribution_cents:m.hoc_cents-m.cost_cents}));
 const totals=merchants.reduce((t,m)=>({
  orders:t.orders+m.orders,active_orders:t.active_orders+m.active_orders,
  driver_cents:t.driver_cents+m.driver_cents,hoc_cents:t.hoc_cents+m.hoc_cents,
  direct_cost_cents:t.direct_cost_cents+m.cost_cents
 }),{orders:0,active_orders:0,driver_cents:0,hoc_cents:0,direct_cost_cents:0});
 const shared_cost_cents=report.costs.filter(c=>c.merchant_id===null).reduce((s,c)=>s+c.cents,0);
 return {merchants,totals:{...totals,shared_cost_cents,contribution_cents:totals.hoc_cents-totals.direct_cost_cents-shared_cost_cents}};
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
 if(source?.currency!=='USD'||source.basis!=='earned_not_paid'||!Array.isArray(source.sources)||!Array.isArray(source.drivers))throw Error('Invalid earnings source.');
 const cent=n=>Number.isSafeInteger(n)&&n>=0;
 const ids=new Set(),byDriver=new Map(),byMerchant=new Map();
 for(const row of source.sources){
  if(!row.sourceId||row.sourceRef!=='hoc:delivery:'+row.sourceId||ids.has(row.sourceId)||!row.driverId||!row.merchantId||!cent(row.driverEarnedCents)||!cent(row.hocEarnedCents))throw Error('Invalid or duplicate earnings reference.');
  ids.add(row.sourceId);
  const d=byDriver.get(row.driverId)??{orders:0,cents:0};d.orders++;d.cents+=row.driverEarnedCents;byDriver.set(row.driverId,d);
  const m=byMerchant.get(row.merchantId)??{orders:0,driver:0,hoc:0};m.orders++;m.driver+=row.driverEarnedCents;m.hoc+=row.hocEarnedCents;byMerchant.set(row.merchantId,m);
 }
 for(const d of source.drivers){
  const expected=byDriver.get(d.driver_id);
  if(!expected||!cent(expected.cents)||expected.orders!==d.orders||expected.cents!==d.earned_cents)throw Error('Driver earnings do not reconcile.');
  byDriver.delete(d.driver_id);
 }
 for(const m of raw.merchants){
  const expected=byMerchant.get(m.merchant_id)??{orders:0,driver:0,hoc:0};
  if(!cent(expected.driver)||!cent(expected.hoc)||expected.orders!==m.orders||expected.driver!==m.driver_cents||expected.hoc!==m.hoc_cents)throw Error('Merchant earnings changed. Refresh both reports.');
  byMerchant.delete(m.merchant_id);
 }
 if(byDriver.size||byMerchant.size)throw Error('Missing earnings dimension.');
 return source;
}
