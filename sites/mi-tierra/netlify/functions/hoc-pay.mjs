// HOC Pay sandbox endpoint for signed in customers. It stays closed unless the server flag,
// test keys and the database gate are all present. Live keys are refused by the adapter.
import {makeStripeSandbox,PayError} from '../lib/hoc-pay.mjs';
import {makePayFlow} from '../lib/hoc-pay-flow.mjs';
import {drivingMeters} from '../lib/hoc-route.mjs';
import {testCart} from '../lib/hoc-carts.mjs';
import {MAX_TIP_CENTS,priceDelivery} from '../../app/delivery-pricing.mjs';
export const config={path:'/api/hoc-pay',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:40}};
const getEnv=k=>typeof Netlify!=='undefined'?Netlify.env.get(k):process.env[k];
export const json=(status,data)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-robots-tag':'noindex, nofollow'}});
const fail=(status,kind,error)=>json(status,{ok:false,kind,error});
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function paySettings(env){
 const s={base:env('MT_SUPABASE_URL')?.replace(/\/+$/,''),anonKey:env('MT_SUPABASE_ANON_KEY'),serviceKey:env('MT_SUPABASE_SERVICE_KEY'),secretKey:env('HOC_PAY_STRIPE_TEST_KEY'),publishableKey:env('HOC_PAY_STRIPE_TEST_PUBLISHABLE_KEY'),platform:env('HOC_PAY_STRIPE_PLATFORM')};
 return env('HOC_PAY_SANDBOX_ENABLED')==='true'&&Object.values(s).every(Boolean)&&/^(?:sk|rk)_test_/.test(s.secretKey)&&/^pk_test_[A-Za-z0-9_]+$/.test(s.publishableKey)?s:null;
}
export function storeFor(s,fetchImpl){
 const headers={apikey:s.serviceKey,'content-type':'application/json',...(s.serviceKey.startsWith('eyJ')?{authorization:'Bearer '+s.serviceKey}:{})};
 return async(name,args)=>{
  let r;try{r=await fetchImpl(s.base+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(args),signal:AbortSignal.timeout(10000)})}catch{throw new PayError('Records did not answer','retry')}
  if(!r.ok)throw new PayError('Records refused the request',r.status>=400&&r.status<500&&r.status!==408&&r.status!==429?'rejected':'retry');
  const text=await r.text();return text?JSON.parse(text):null;
 };
 }
export const payFlowFor=(s,fetchImpl)=>makePayFlow({store:storeFor(s,fetchImpl),stripe:makeStripeSandbox({secretKey:s.secretKey,platformAccountId:s.platform,fetchImpl})});
// Prices one test cart to one saved address. Every number comes from the server.
async function price(s,fetchImpl,userId,b,env){
 const store=storeFor(s,fetchImpl),cart=testCart(b.cart),ends=await store('hoc_pay_route',{p_user:userId,p_merchant:b.merchant,p_address:b.addressId});
 const meters=await drivingMeters({key:env('MT_GOOGLE_ROUTES_KEY'),fetchImpl,origin:ends.pickup_address,to:ends}),q=priceDelivery(meters);
 if(!q.ok)throw new PayError('No price for this distance',q.reason);
 if(q.tier!=='on_demand')throw new PayError('Scheduled delivery is closed','scheduled');
 const r=await store('hoc_pay_price',{p_user:userId,p_quote:b.quoteId,p_merchant:b.merchant,p_address:b.addressId,p_pickup_address:ends.pickup_address,p_cart:b.cart,p_items:cart.items,p_subtotal_cents:cart.subtotalCents,p_tax_cents:cart.taxCents,p_meters:meters});
 if(r.driver_fee_cents!==q.driverFeeCents||r.hoc_fee_cents!==q.hocFeeCents)throw new PayError('Price rules differ','mismatch');
 return {quote:r};
}
async function checkout(s,fetchImpl,userId,b){
 const r=await storeFor(s,fetchImpl)('hoc_pay_checkout',{p_user:userId,p_quote:b.quoteId,p_tip_cents:b.tipCents,p_total_cents:b.totalCents});
 if(r.problem)throw new PayError('Checkout stopped',r.problem);
 return {orderId:r.order_id,totalCents:r.total_cents};
}
// Fixed wording only. Provider and database messages never reach the browser.
const PROBLEMS={
 changed:[409,'The total changed, so nothing was charged. Review the order again.'],
 review:[409,'An earlier payment for this order is being checked. Please do not pay another way yet.'],
 rejected:[422,'That could not be done. Refresh and check the order.'],
 retry:[503,'We could not finish checking. Check the payment status before trying again.'],
 ambiguous:[503,'We could not finish checking. Check the payment status before trying again.'],
 too_far:[422,'This address is more than 10 driving miles from the merchant, so it is outside the delivery area. Private Line Courier may be able to help.'],
 scheduled:[422,'This address is between 7.5 and 10 driving miles away. Scheduled delivery is not open yet.'],
 distance:[503,'We could not confirm the driving distance, so there is no price. Check the address and try again.'],
 expired:[409,'This price expired. Get a new price.'],
 ordered:[409,'This order was already placed. Refresh to see it.'],
 profile:[409,'Add your name and mobile phone in Profile first.'],
 unpaid:[409,'Pay or finish your earlier orders first.'],
 mismatch:[502,'This payment needs a review by Heart of Columbus.']
};
const count=v=>Number.isSafeInteger(v)&&v>=0;
const ACTIONS={
 quote:{need:b=>uuid(b.quoteId)&&uuid(b.addressId)&&/^[a-z0-9-]{1,80}$/.test(b.merchant||'')&&testCart(b.cart)!==null,run:(f,userId,b,x)=>price(x.s,x.fetchImpl,userId,b,x.env)},
 checkout:{need:b=>uuid(b.quoteId)&&count(b.tipCents)&&b.tipCents<=MAX_TIP_CENTS&&count(b.totalCents)&&b.totalCents>0,run:(f,userId,b,x)=>checkout(x.s,x.fetchImpl,userId,b)},
 card_start:{need:b=>uuid(b.consentId)&&b.agreed===true&&typeof b.termsVersion==='string'&&b.termsVersion.length<=40,run:(f,userId,b)=>f.startCard({userId,consentId:b.consentId,termsVersion:b.termsVersion}).then(x=>({clientSecret:x.clientSecret}))},
 card_finish:{need:b=>uuid(b.consentId),run:(f,userId,b)=>f.finishCard({userId,consentId:b.consentId}).then(()=>({saved:true}))},
 card_remove:{need:b=>uuid(b.consentId),run:(f,userId,b)=>f.removeCard({userId,consentId:b.consentId}).then(x=>({removed:true,pending:x.pending.length}))},
 pay:{need:b=>uuid(b.orderId)&&uuid(b.consentId)&&Number.isSafeInteger(b.totalCents)&&b.totalCents>0,run:(f,userId,b)=>f.pay({userId,orderId:b.orderId,consentId:b.consentId,totalCents:b.totalCents}).then(x=>x.status==='succeeded'?{status:'paid'}:{status:x.status,accountId:x.accountId,clientSecret:x.clientSecret})},
 check:{need:b=>uuid(b.orderId),run:(f,userId,b)=>f.check({userId,orderId:b.orderId}).then(x=>({status:x.status}))},
 cancel:{need:b=>uuid(b.attemptId),run:(f,userId,b)=>f.cancel({userId,attemptId:b.attemptId}).then(x=>({status:x.state==='canceled'?'canceled':'paid'}))}
};
export async function handlePay(req,{env=getEnv,fetchImpl=fetch}={}){
 const s=paySettings(env);
 if(req.method==='GET')return json(200,s?{enabled:true,sandbox:true,supabaseUrl:s.base,anonKey:s.anonKey,publishableKey:s.publishableKey}:{enabled:false});
 if(req.method!=='POST')return fail(405,'rejected','Method not allowed.');
 if(req.headers.get('origin')!==new URL(req.url).origin)return fail(403,'rejected','Not allowed.');
 if(!req.headers.get('content-type')?.includes('application/json'))return fail(415,'rejected','Invalid content type.');
 if(!s)return fail(503,'closed','HOC Pay is not open.');
 const auth=req.headers.get('authorization');if(!/^Bearer \S+$/.test(auth||''))return fail(401,'signin','Sign in first.');
 const raw=await req.text();if(raw.length>2000)return fail(413,'rejected','Request too large.');
 let b;try{b=JSON.parse(raw)}catch{}
 const action=b&&typeof b==='object'&&Object.hasOwn(ACTIONS,b.action)?ACTIONS[b.action]:null;
 if(!action||!action.need(b))return fail(400,'rejected','Invalid request.');
 try{
  let who;try{who=await fetchImpl(s.base+'/auth/v1/user',{headers:{apikey:s.anonKey,authorization:auth},signal:AbortSignal.timeout(10000)})}catch{throw new PayError('Sign in did not answer','retry')}
  if(who.status>=500)throw new PayError('Sign in did not answer','retry');
  const user=who.ok?await who.json():null;if(!uuid(user?.id)||!user.email_confirmed_at)return fail(401,'signin','Sign in first.');
  return json(200,{ok:true,...await action.run(payFlowFor(s,fetchImpl),user.id,b,{s,fetchImpl,env})});
 }catch(e){const kind=Object.hasOwn(PROBLEMS,e?.kind||'')?e.kind:'retry',[status,message]=PROBLEMS[kind];return fail(status,kind,message)}
}
export default req=>handlePay(req);
