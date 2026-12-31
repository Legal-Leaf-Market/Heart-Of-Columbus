// Pilot scheduling policy only; server-side route and payment receipts remain authoritative.
// No batching bypass or production activation in this module.
export const LOCAL_POLICY_VERSION='local-2026-12-29-v1';
export const LOCAL_MAX_METERS=16093, ON_DEMAND_MAX_METERS=12070;
export const SCHEDULED_MIN_SUBTOTAL=5000, ADVANCE_MINUTES=120, CONFIRM_MINUTES=60;
const M=60000;
const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/Indiana/Indianapolis',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const validTime=x=>Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const fail=reason=>({ok:false,reason});
export function territoryTier(distanceMeters){
 if(!Number.isSafeInteger(distanceMeters)||distanceMeters<0)return 'invalid';
 if(distanceMeters<=ON_DEMAND_MAX_METERS)return 'on_demand';
 if(distanceMeters<=LOCAL_MAX_METERS)return 'scheduled_gated';
 return 'courier_only';
}
function inPeak(epoch){const parts=fmt.formatToParts(epoch);const minute=Number(parts.find(p=>p.type==='hour').value)*60+Number(parts.find(p=>p.type==='minute').value);return minute>=690&&minute<780;}
// Half-open [start,end) route window; check each local minute including DST transitions.
// Pilot routes must have a verified bounded window; a user-entered estimate is not proof.
export function overlapsLunchPeak(start,end){
 if(!validTime(start)||!validTime(end)||end<=start||end-start>4*60*M)return true;
 if(inPeak(start)||inPeak(end-1))return true;
 for(let t=(Math.floor(start/M)+1)*M;t<end;t+=M)if(inPeak(t))return true;
 return false;
}
export function scheduledEligibility({distanceMeters,subtotalCents,createdAt,pickupAt,routeStart,routeEnd}={}){
 const tier=territoryTier(distanceMeters);
 if(tier==='invalid')return fail('invalid_distance');
 if(tier==='courier_only')return fail('courier_only');
 if(tier==='on_demand')return {ok:true,tier};
 if(!Number.isSafeInteger(subtotalCents)||subtotalCents<SCHEDULED_MIN_SUBTOTAL)return fail('scheduled_minimum');
 if(!validTime(createdAt)||!validTime(pickupAt)||pickupAt-createdAt<ADVANCE_MINUTES*M)return fail('scheduled_advance');
 if(!validTime(routeStart)||!validTime(routeEnd)||routeStart<createdAt||routeStart>pickupAt||pickupAt>=routeEnd||overlapsLunchPeak(routeStart,routeEnd))return fail('scheduled_route_window');
 return {ok:true,tier};
}
// The switch decides new business only. An order that is already paid is never stopped by it.
export function scheduledIntakeDecision({quote,scheduledEnabled=false}={}){
 const valid=scheduledEligibility(quote);
 return valid.ok&&valid.tier!=='on_demand'&&scheduledEnabled!==true?fail('scheduled_disabled'):valid;
}
// action 'dispatch' covers dispatch and driver claim, up to the pickup time. 'pickup' is a driver
// who already has the order collecting it, until the approved route ends.
export function scheduledDispatchDecision({quote,confirmedAt,confirmedPickupAt,merchantVerified,paidReceipt,now,batchRequested=false,action='dispatch'}={}){
 const valid=scheduledEligibility(quote);
 if(!valid.ok)return valid;
 if(paidReceipt!==true)return fail('payment_required');
 if(valid.tier==='on_demand')return valid;
 if(action!=='dispatch'&&action!=='pickup')return fail('invalid_action');
 // This flag is visibility-only. Grouping cannot bypass the peak or readiness rules.
 if(merchantVerified!==true||!validTime(confirmedAt)||confirmedAt<quote.createdAt||confirmedPickupAt!==quote.pickupAt||confirmedAt>quote.pickupAt-CONFIRM_MINUTES*M)return fail('merchant_confirmation_required');
 if(!validTime(now)||now<confirmedAt||now<quote.routeStart||(action==='dispatch'&&now>quote.pickupAt)||now>=quote.routeEnd||inPeak(now))return fail('outside_dispatch_window');
 return {ok:true,tier:valid.tier,batchRequested:batchRequested===true};
}
