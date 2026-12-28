// Mi Tierra's single-driver adaptation of the HOC NDA Parcel pilot.
// Public checkout is intentionally closed until the owners approve the menu,
// fee, service area and payment terms. Demo records never contain real PII.
export const DRIVER_NAME='Jake Kennedy';
export const DELIVERY_DEMO_KEY='mt-delivery-pilot-v1';
export const DEMO_DROPOFFS={downtown:'Downtown Columbus (fictional stop)',east:'East Columbus (fictional stop)',outer:'Outer service area (fictional stop)'};
export const DEMO_DISTANCE={downtown:2414,east:6437,outer:12070};
export const FAILURE_REASONS={recipient_unavailable:'Recipient unavailable',address_inaccessible:'Could not reach the door',other:'Other — contact the counter'};
export const DELIVERY_APPROVED=false;
export const HOC_FEE_CENTS=100;
export const MAX_DELIVERY_METERS=12070; // 7.5 miles rounded down, never accept above radius
export function quoteDelivery(distanceMeters){
 if(!Number.isInteger(distanceMeters)||distanceMeters<0||distanceMeters>MAX_DELIVERY_METERS)return {ok:false,error:'Delivery is limited to 7.5 driving miles one way.'};
 const driverFeeCents=500+Math.round(500*distanceMeters/MAX_DELIVERY_METERS);
 return {ok:true,distanceMeters,miles:Math.round(distanceMeters/1609.344*100)/100,driverFeeCents,hocFeeCents:HOC_FEE_CENTS,totalFeeCents:driverFeeCents+HOC_FEE_CENTS};
}
export function deliveryPolicy(env,approved=DELIVERY_APPROVED){
 // Payment routing, merchant approval and the server-owned route key are prerequisites.
 const enabled=approved&&env('MT_DELIVERY_ENABLED')==='true'&&!!env('MT_GOOGLE_ROUTES_KEY')&&env('MT_DELIVERY_PAYMENT_READY')==='true';
 return enabled?{enabled:true,maxMiles:7.5,hocFeeCents:100,minDriverFeeCents:500,maxDriverFeeCents:1000}:{enabled:false};
}
const clean=(v,max)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max):'';
export function validateDeliveryAddress(body){
 const address=clean(body.deliveryAddress,160),city=clean(body.deliveryCity,60),zip=typeof body.deliveryZip==='string'?body.deliveryZip.trim():'',notes=clean(body.deliveryNotes,160);
 if(address.length<6||city.length<2||!/^\d{5}$/.test(zip))return {ok:false,error:'Please enter a complete Indiana delivery address.'};
 return {ok:true,delivery:{address,city,state:'IN',zip,notes:notes||null}};
}
export async function verifyDeliveryQuote(body,policy,{env,fetchImpl=fetch,origin='1461 Central Ave, Columbus, IN 47201, USA'}){
 if(!policy?.enabled)return {ok:false,error:'Delivery is not available yet.'};
 const checked=validateDeliveryAddress(body);if(!checked.ok)return checked;
 const d=checked.delivery;
 try{
  const r=await fetchImpl('https://routes.googleapis.com/directions/v2:computeRoutes',{method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':env('MT_GOOGLE_ROUTES_KEY'),'X-Goog-FieldMask':'routes.distanceMeters'},body:JSON.stringify({origin:{address:origin},destination:{address:d.address+', '+d.city+', IN '+d.zip+', USA'},travelMode:'DRIVE',routingPreference:'TRAFFIC_UNAWARE'}),signal:AbortSignal.timeout(10000)});
  if(!r.ok)return {ok:false,error:'Unable to verify delivery distance. Please call the restaurant.'};
  const x=await r.json(),q=quoteDelivery(x.routes?.[0]?.distanceMeters);
  if(!q.ok)return q;
  return {...q,delivery:{...d,distance_meters:q.distanceMeters,driver_fee_cents:q.driverFeeCents,hoc_fee_cents:q.hocFeeCents}};
 }catch{return {ok:false,error:'Unable to verify delivery distance. Please call the restaurant.'}}
}
export function readDeliveryDemo(){try{const x=JSON.parse(localStorage.getItem(DELIVERY_DEMO_KEY)||'[]');return Array.isArray(x)?x.filter(r=>r.demo===true&&Date.now()-Date.parse(r.created_at)<86400000).slice(0,30):[]}catch{return[]}}
export function writeDeliveryDemo(rows){localStorage.setItem(DELIVERY_DEMO_KEY,JSON.stringify(rows.slice(0,30)))}
export function newDeliveryDemo({items,dropoff,when,now=Date.now(),id=crypto.randomUUID()}){
 if(!Object.hasOwn(DEMO_DROPOFFS,dropoff)||!Array.isArray(items)||!items.length)throw Error('Invalid sample delivery');
 return {id,order_number:'DEMO-'+id.slice(0,6).toUpperCase(),demo:true,created_at:new Date(now).toISOString(),pickup_time:when,order_items:items.map(({id,name,qty})=>({id,name,qty})),dropoff:DEMO_DROPOFFS[dropoff],quote:quoteDelivery(DEMO_DISTANCE[dropoff]),status:'new',attempt:0,events:[{event:'new',at:new Date(now).toISOString(),attempt:0}]};
}
export function advanceDemo(row,event,role,{attempt=row.attempt,reason,handoffConfirmed=false,now=Date.now()}={}){
 if(!row.demo||row.attempt!==attempt)throw Error('Delivery attempt changed. Refresh the job.');
 const table={accepted:['dispatch','new'],ready:['dispatch','accepted'],assigned:['dispatch','ready'],picked_up:['driver','assigned'],handed_off:['driver','picked_up'],failed:['driver','picked_up'],returned:['dispatch','failed'],rescheduled:['dispatch','returned'],cancelled:['dispatch',['new','accepted','ready','assigned','returned']]};
 const rule=table[event];if(!rule||rule[0]!==role||!(Array.isArray(rule[1])?rule[1]:[rule[1]]).includes(row.status))throw Error('That delivery action is unavailable.');
 if(event==='handed_off'&&!handoffConfirmed)throw Error('Confirm the handoff first.');
 if(event==='failed'&&!Object.hasOwn(FAILURE_REASONS,reason))throw Error('Choose a reason.');
 const next=event==='rescheduled'?'assigned':event,newAttempt=['assigned','rescheduled'].includes(event)?row.attempt+1:row.attempt;
 return {...row,status:next,attempt:newAttempt,driver:newAttempt?DRIVER_NAME:null,events:[...row.events,{event,at:new Date(now).toISOString(),attempt:newAttempt,...(event==='failed'?{reason}:{})}]};
}
