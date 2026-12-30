// Turns weekly records into a scorecard, and plans driver hours from numbers someone types in.
// Plans are assumptions and are labeled that way. Missing facts stay null, never zero.
const int=x=>Number.isSafeInteger(x)&&x>=0,num=(x,lo,hi)=>typeof x==='number'&&Number.isFinite(x)&&x>=lo&&x<=hi,ratio=(a,b)=>b>0?a/b:null;
const need=(ok,why)=>{if(!ok)throw Error(why)};
export function scorecard(r){
 need(r&&/^\d{4}-\d\d-\d\d$/.test(r.week)&&['paid_orders','hoc_fee_charged_cents','hoc_fee_earned_cents','delivered_of_paid','ended_undelivered','still_open','outcome_unknown','refunds_not_tracked_orders'].every(k=>int(r[k]))&&Array.isArray(r.drivers),'Weekly record is incomplete');
 need(r.hoc_fee_charged_cents===r.paid_orders*100,'HOC fee is not one dollar per order');need(r.delivered_of_paid+r.ended_undelivered+r.still_open+r.outcome_unknown===r.paid_orders,'Paid orders do not add up');
 const worked=r.drivers.filter(d=>d.deliveries>0),deliveries=worked.reduce((n,d)=>n+d.deliveries,0),noHours=worked.filter(d=>d.minutes==null).length,noMiles=worked.filter(d=>d.miles_tenths==null).length,noCode=worked.filter(d=>!d.code).length;
 const loose=k=>r.drivers.filter(d=>d[k]>0).length,looseHours=loose('unclassified_minutes'),looseMiles=loose('unclassified_miles_tenths'),looseCosts=r.unclassified_cost_cents>0;
 const minutes=noHours||looseHours?null:r.drivers.reduce((n,d)=>n+(d.minutes??0),0),miles=noMiles||looseMiles?null:r.drivers.reduce((n,d)=>n+(d.miles_tenths??0),0)/10;
 const owner=r.owner_known===true&&!noCode?worked.filter(d=>d.is_owner).reduce((n,d)=>n+d.deliveries,0):null,settled=r.delivered_of_paid+r.ended_undelivered;
 return {week:r.week,sandbox:r.sandbox===true,complete:r.complete===true,paidOrders:r.paid_orders,hocFeeChargedCents:r.hoc_fee_charged_cents,hocFeeEarnedCents:r.hoc_fee_earned_cents,
  hocRefundsCents:r.hoc_refunds_cents,hocProcessingCents:looseCosts?null:r.hoc_processing_cents,customerRefundsCents:r.customer_refunds_cents,
  deliveries,completionRate:r.outcome_unknown?null:ratio(r.delivered_of_paid,settled),driverHours:minutes===null?null:minutes/60,miles,
  deliveriesPerHour:minutes===null?null:ratio(deliveries,minutes/60),milesPerDelivery:miles===null?null:ratio(miles,deliveries),ownerDeliveries:owner,ownerShare:owner===null?null:ratio(owner,deliveries),
  missing:[...(noHours?[`${noHours} driver(s) have no hours entered`]:[]),...(noMiles?[`${noMiles} driver(s) have no miles entered`]:[]),...(noCode?[`${noCode} driver(s) have no number`]:[]),...(r.owner_known?[]:['Owner is not marked']),
   ...(looseHours?[`${looseHours} driver(s) have hours not marked real or test`]:[]),...(looseMiles?[`${looseMiles} driver(s) have miles not marked real or test`]:[]),...(looseCosts?['Some HOC costs are not marked real or test']:[]),...(r.hoc_processing_cents==null?['Processing costs not entered']:[]),...(r.refunds_not_tracked_orders?[`${r.refunds_not_tracked_orders} order(s) paid outside HOC Pay have no refund record`]:[]),...(r.outcome_unknown?[`${r.outcome_unknown} order(s) have no known outcome`]:[])]};
}
const nextWeek=w=>new Date(Date.parse(w+'T00:00:00Z')+7*864e5).toISOString().slice(0,10);
// The milestone needs finished, real, back to back weeks. An unknown owner share never counts.
export function milestone(cards,{orders=250,weeks=4}={}){
 let run=0,best=0,prev=null;for(const c of [...cards].sort((a,b)=>a.week<b.week?-1:1)){need(c.week!==prev,'Week listed twice');const ok=c.complete&&!c.sandbox&&c.paidOrders>=orders&&c.ownerDeliveries===0&&c.deliveries>0;run=ok?(prev&&nextWeek(prev)===c.week?run+1:1):0;best=Math.max(best,run);prev=c.week}
 return {met:best>=weeks,streak:run,best};
}
export function capacity({ordersPerWeek,deliveriesPerHour,buffer,drivers,hocShare=1}){
 need(num(ordersPerWeek,0,100000)&&num(deliveriesPerHour,.1,20)&&num(buffer,0,2)&&num(hocShare,0,1)&&Number.isInteger(drivers)&&drivers>=0,'Check the planning numbers');
 const driving=ordersPerWeek*hocShare/deliveriesPerHour,hours=driving*(1+buffer);
 return {assumption:true,drivingHours:driving,scheduledHours:hours,hoursPerDriver:drivers?hours/drivers:null,monthlyFeeCents:Math.round(ordersPerWeek*100*52/12)};
}
// shifts: {id,hours,orders}. roster: {code,isOwner,maxHours,can:[shift ids]}. Shifts with the fewest
// possible drivers fill first. The owner is used only when allowOwner is true.
export function planShifts({shifts,roster,deliveriesPerHour,buffer,allowOwner=false}){
 need(num(deliveriesPerHour,.1,20)&&num(buffer,0,2)&&Array.isArray(shifts)&&Array.isArray(roster)&&new Set(shifts.map(s=>s.id)).size===shifts.length&&new Set(roster.map(d=>d.code)).size===roster.length,'Check the plan');
 need(shifts.every(s=>s.id&&num(s.hours,.25,14)&&num(s.orders,0,10000))&&roster.every(d=>/^\d\d$/.test(d.code)&&num(d.maxHours,0,60)&&Array.isArray(d.can)&&d.can.every(x=>shifts.some(s=>s.id===x))),'Check shifts and drivers');
 const crew=roster.filter(d=>allowOwner||!d.isOwner).map(d=>({...d,left:d.maxHours})),need_=s=>Math.ceil(s.orders*(1+buffer)/(deliveriesPerHour*s.hours)-1e-9);
 const plan=[...shifts].sort((a,b)=>crew.filter(d=>d.can.includes(a.id)).length-crew.filter(d=>d.can.includes(b.id)).length).map(s=>{const want=need_(s),drivers=[];
  for(const d of crew.filter(d=>d.can.includes(s.id)).sort((a,b)=>b.left-a.left||(a.code<b.code?-1:1))){if(drivers.length===want)break;if(d.left>=s.hours){d.left-=s.hours;drivers.push(d.code)}}
  return {id:s.id,needed:want,drivers,gap:want-drivers.length,gapHours:(want-drivers.length)*s.hours}});
 const order=new Map(shifts.map((s,i)=>[s.id,i]));plan.sort((a,b)=>order.get(a.id)-order.get(b.id));
 return {assumption:true,plan,gapHours:plan.reduce((n,s)=>n+s.gapHours,0),hours:Object.fromEntries(crew.map(d=>[d.code,d.maxHours-d.left]))};
}
