import {validateDeliveryAddress,verifyDeliveryQuote} from '../../app/delivery-core.mjs';
import {MAX_TIP_CENTS,priceDelivery} from '../../app/delivery-pricing.mjs';
import {drivingMeters} from '../lib/hoc-route.mjs';
export const config={path:'/api/merchant-delivery',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:30}};
const getEnv=k=>typeof Netlify!=='undefined'?Netlify.env.get(k):process.env[k];
const json=(status,data)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-robots-tag':'noindex, nofollow'}});
const fail=(status,error)=>json(status,{ok:false,error});
const trim=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
// Price rule v2, with the same route lookup and price function as HOC Pay. The database checks it again.
async function quoteV2(body,{env,fetchImpl,origin}){
 const checked=validateDeliveryAddress(body);if(!checked.ok)return checked;
 let meters;try{meters=await drivingMeters({key:env('MT_GOOGLE_ROUTES_KEY'),fetchImpl,origin,to:checked.delivery})}catch{meters=null}
 const q=priceDelivery(meters);
 if(!q.ok)return {ok:false,error:q.reason==='too_far'?'This address is more than 10 driving miles away, so it is outside the delivery area.':'Unable to verify delivery distance. Check the address and try again.'};
 if(q.tier!=='on_demand')return {ok:false,error:'This address is between 7.5 and 10 driving miles away. Scheduled delivery ($'+(q.driverFeeCents/100).toFixed(2)+' driver fee) is not open yet.'};
 return {ok:true,miles:Math.round(meters/1609.344*100)/100,driverFeeCents:q.driverFeeCents,hocFeeCents:q.hocFeeCents,totalFeeCents:q.driverFeeCents+q.hocFeeCents,delivery:{...checked.delivery,distance_meters:meters,driver_fee_cents:q.driverFeeCents,hoc_fee_cents:q.hocFeeCents,price_version:q.priceVersion}};
}
export async function handleMerchantDelivery(req,{env=getEnv,fetchImpl=fetch,now=Date.now()}={}){
 if(req.method!=='POST')return fail(405,'Method not allowed.');
 if(req.headers.get('origin')!==new URL(req.url).origin)return fail(403,'Not allowed.');
 if(!req.headers.get('content-type')?.includes('application/json'))return fail(415,'Invalid content type.');
 const base=env('MT_SUPABASE_URL')?.replace(/\/+$/,''),anon=env('MT_SUPABASE_ANON_KEY'),key=env('MT_SUPABASE_SERVICE_KEY'),auth=req.headers.get('authorization');
 if(!base||!anon||!key||!env('MT_GOOGLE_ROUTES_KEY')||env('HOC_EXTERNAL_INTAKE_ENABLED')!=='true'||env('MT_DELIVERY_PAYMENT_READY')!=='true')return fail(503,'Merchant delivery intake is not activated.');
 if(!auth?.startsWith('Bearer '))return fail(401,'Sign in first.');
 const raw=await req.text();if(raw.length>8000)return fail(413,'Request too large.');
 let body;try{body=JSON.parse(raw)}catch{return fail(400,'Invalid request.')}
 if(!body||typeof body!=='object'||Array.isArray(body)||!(/^[a-z0-9-]+$/.test(body.merchant||''))||body.merchant==='mi-tierra'||!['quote','submit'].includes(body.action))return fail(400,'Invalid merchant or action.');
 try{
  const headers={apikey:anon,authorization:auth,'content-type':'application/json'};
  const userRes=await fetchImpl(base+'/auth/v1/user',{headers});
  if(!userRes.ok)return fail(401,'Sign in first.');
  const user=await userRes.json();if(!user.id||!user.email_confirmed_at)return fail(403,'Verified merchant account required.');
  const configRes=await fetchImpl(base+'/rest/v1/rpc/hoc_merchant_config',{method:'POST',headers,body:JSON.stringify({p_merchant:body.merchant})});
  if(!configRes.ok)return fail(403,'Merchant access denied.');
  const m=await configRes.json();if(m.merchant_id!==body.merchant||!m.intake_enabled||!m.pickup_address)return fail(503,'This merchant is not activated.');
  // Off by default: only a merchant whose own record says v2 gets the v2 price.
  const quote=m.price_version==='v2'?await quoteV2(body,{env,fetchImpl,origin:m.pickup_address}):await verifyDeliveryQuote(body,{enabled:true},{env,fetchImpl,origin:m.pickup_address});
  if(!quote.ok)return fail(422,quote.error);
  const fees={miles:quote.miles,driverFeeCents:quote.driverFeeCents,hocFeeCents:quote.hocFeeCents,totalFeeCents:quote.totalFeeCents};
  if(body.action==='quote')return json(200,{ok:true,...fees});
  if(body.confirmedDeliveryFeeCents!==quote.totalFeeCents)return fail(409,'Fee changed; review the quote again.');
  const name=trim(body.customerName,80),phone=trim(body.customerPhone,20),ref=trim(body.externalRef,80),pickup=Date.parse(body.pickupTime),subtotal=body.subtotalCents;
  if(name.length<2||!/^\+1[2-9][0-9]{2}[2-9][0-9]{6}$/.test(phone)||!ref||!Number.isInteger(subtotal)||subtotal<1||subtotal>1000000||!Number.isFinite(pickup)||pickup<now-3600000||pickup>now+7*86400000||!(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId||'')))return fail(422,'Check the merchant order reference, customer, pickup time and subtotal.');
  // Merchants with signed payment proof freeze the whole checkout before collecting anything.
  const exact={};
  if(m.payment_proof==='signed'){
   const x=[body.discountCents,body.taxCents,body.tipCents];
   if(!x.every(v=>Number.isSafeInteger(v)&&v>=0)||x[0]>1000000||x[1]>200000||x[2]>MAX_TIP_CENTS)return fail(422,'Enter the discount, tax and tip as exact amounts. Use 0 for none.');
   if(body.confirmedTotalCents!==subtotal+x[1]+quote.totalFeeCents+x[2])return fail(409,'The total changed; review the quote again.');
   Object.assign(exact,{discount_cents:x[0],tax_cents:x[1],tip_cents:x[2]});
  }
  const serviceHeaders={apikey:key,'content-type':'application/json'};if(key.startsWith('eyJ'))serviceHeaders.authorization='Bearer '+key;
  const r=await fetchImpl(base+'/rest/v1/rpc/hoc_external_request',{method:'POST',headers:serviceHeaders,body:JSON.stringify({p_merchant:body.merchant,p_actor:user.id,p_order:{external_ref:ref,request_id:body.requestId,customer_name:name,customer_phone:phone,pickup_time:new Date(pickup).toISOString(),subtotal_cents:subtotal,...exact},p_delivery:{...quote.delivery,pickup_address:m.pickup_address}})});
  if(!r.ok)return fail(r.status===429?429:409,'Order could not be submitted. Check the existing order reference before retrying.');
  const order=await r.json();if(!order?.order_number)return fail(502,'Unable to confirm order; check the queue.');
  return json(200,{ok:true,orderNumber:order.order_number,...fees});
 }catch{return fail(502,'Unable to verify delivery. Please retry or contact dispatch.')}
}
export default req=>handleMerchantDelivery(req);

