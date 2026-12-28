import {verifyDeliveryQuote} from '../../app/delivery-core.mjs';
export const config={path:'/api/merchant-delivery',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:30}};
const getEnv=k=>typeof Netlify!=='undefined'?Netlify.env.get(k):process.env[k];
const json=(status,data)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-robots-tag':'noindex, nofollow'}});
const fail=(status,error)=>json(status,{ok:false,error});
const trim=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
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
  const quote=await verifyDeliveryQuote(body,{enabled:true},{env,fetchImpl,origin:m.pickup_address});
  if(!quote.ok)return fail(422,quote.error);
  const fees={miles:quote.miles,driverFeeCents:quote.driverFeeCents,hocFeeCents:quote.hocFeeCents,totalFeeCents:quote.totalFeeCents};
  if(body.action==='quote')return json(200,{ok:true,...fees});
  if(body.confirmedDeliveryFeeCents!==quote.totalFeeCents)return fail(409,'Fee changed; review the quote again.');
  const name=trim(body.customerName,80),phone=trim(body.customerPhone,20),ref=trim(body.externalRef,80),pickup=Date.parse(body.pickupTime),subtotal=body.subtotalCents;
  if(body.paid!==true||name.length<2||!/^\+1[2-9][0-9]{2}[2-9][0-9]{6}$/.test(phone)||!ref||!Number.isInteger(subtotal)||subtotal<1||subtotal>1000000||!Number.isFinite(pickup)||pickup<now-3600000||pickup>now+7*86400000||!(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId||'')))return fail(422,'Check the paid order reference, customer, pickup time and subtotal.');
  const serviceHeaders={apikey:key,'content-type':'application/json'};if(key.startsWith('eyJ'))serviceHeaders.authorization='Bearer '+key;
  const r=await fetchImpl(base+'/rest/v1/rpc/hoc_external_delivery',{method:'POST',headers:serviceHeaders,body:JSON.stringify({p_merchant:body.merchant,p_actor:user.id,p_order:{external_ref:ref,request_id:body.requestId,customer_name:name,customer_phone:phone,pickup_time:new Date(pickup).toISOString(),subtotal_cents:subtotal,paid:true},p_delivery:{...quote.delivery,pickup_address:m.pickup_address}})});
  if(!r.ok)return fail(r.status===429?429:409,'Order could not be submitted. Check the existing order reference before retrying.');
  const order=await r.json();if(!order?.order_number)return fail(502,'Unable to confirm order; check the queue.');
  return json(200,{ok:true,orderNumber:order.order_number,...fees});
 }catch{return fail(502,'Unable to verify delivery. Please retry or contact dispatch.')}
}
export default req=>handleMerchantDelivery(req);
