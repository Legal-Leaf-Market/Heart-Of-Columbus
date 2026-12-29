// HOC delivery price rule v2, owner approved 2026-12-29. Pure whole number math, no network.
// The same formula is in supabase/hoc-pricing.sql, and the proof compares every meter.
export const PRICE_VERSION='v2',HOC_FEE_CENTS=100,MAX_TIP_CENTS=20000;
// Whole meters, each limit rounded down: 2 mi 3218.688, 7.5 mi 12070.08, 10 mi 16093.44.
export const FLAT_METERS=3218,ON_DEMAND_METERS=12070,MAX_METERS=16093;
export function driverFeeCents(meters){
 if(!Number.isSafeInteger(meters)||meters<0||meters>MAX_METERS)return null;
 if(meters<=FLAT_METERS)return 600;
 // 600 + 900 * (meters - 3218.688) / 8851.392, times 1000 to stay whole, rounded half up.
 if(meters<=ON_DEMAND_METERS)return 600+Math.floor((1800*(1000*meters-3218688)+8851392)/17702784);
 return 2000;
}
export function priceDelivery(meters){
 const fee=driverFeeCents(meters);
 if(fee===null)return {ok:false,reason:Number.isSafeInteger(meters)&&meters>MAX_METERS?'too_far':'distance'};
 return {ok:true,meters,priceVersion:PRICE_VERSION,tier:meters<=ON_DEMAND_METERS?'on_demand':'scheduled',driverFeeCents:fee,hocFeeCents:HOC_FEE_CENTS};
}
// Approved rules for the scheduled tier, more than 7.5 and up to 10 driving miles. The tier is
// closed: nothing in the checkout can use these until the dispatch and approval guard lands.
export const SCHEDULED={minSubtotalCents:5000,noticeMinutes:120,confirmMinutes:60,timeZone:'America/Indiana/Indianapolis',peakStart:'11:30',peakEnd:'13:00'};
const localTime=new Intl.DateTimeFormat('en-GB',{timeZone:SCHEDULED.timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function scheduledProblem({subtotalCents,pickup,now}){
 if(!Number.isSafeInteger(subtotalCents)||!Number.isFinite(pickup)||!Number.isFinite(now))return 'invalid';
 if(subtotalCents<SCHEDULED.minSubtotalCents)return 'minimum';
 if(pickup<now+SCHEDULED.noticeMinutes*60000)return 'notice';
 const t=localTime.format(pickup);return t>=SCHEDULED.peakStart&&t<SCHEDULED.peakEnd?'peak':null;
}
export const scheduledConfirmed=({pickup,confirmedAt})=>Number.isFinite(pickup)&&Number.isFinite(confirmedAt)&&confirmedAt<=pickup-SCHEDULED.confirmMinutes*60000;
// Blank means no tip. Anything that is not plain dollars and cents is refused, never guessed.
export function tipCents(value){
 const s=String(value??'').trim().replace(/^\$/,'');if(!s)return 0;
 const m=/^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(s);if(!m)return null;
 const c=Number(m[1])*100+Number((m[2]||'').padEnd(2,'0'));return c<=MAX_TIP_CENTS?c:null;
}
