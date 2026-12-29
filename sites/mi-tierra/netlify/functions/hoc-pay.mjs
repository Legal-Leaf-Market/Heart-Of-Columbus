// HOC Pay sandbox endpoint for signed in customers. It stays closed unless the server flag,
// test keys and the database gate are all present. Live keys are refused by the adapter.
import {makeStripeSandbox,PayError} from '../lib/hoc-pay.mjs';
import {makePayFlow} from '../lib/hoc-pay-flow.mjs';
export const config={path:'/api/hoc-pay',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:40}};
const getEnv=k=>typeof Netlify!=='undefined'?Netlify.env.get(k):process.env[k];
export const json=(status,data)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-robots-tag':'noindex, nofollow'}});
const fail=(status,kind,error)=>json(status,{ok:false,kind,error});
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function paySettings(env){
 const s={base:env('MT_SUPABASE_URL')?.replace(/\/+$/,''),anonKey:env('MT_SUPABASE_ANON_KEY'),serviceKey:env('MT_SUPABASE_SERVICE_KEY'),secretKey:env('HOC_PAY_STRIPE_TEST_KEY'),publishableKey:env('HOC_PAY_STRIPE_TEST_PUBLISHABLE_KEY'),platform:env('HOC_PAY_STRIPE_PLATFORM')};
 return env('HOC_PAY_SANDBOX_ENABLED')==='true'&&Object.values(s).every(Boolean)&&/^(?:sk|rk)_test_/.test(s.secretKey)&&/^pk_test_[A-Za-z0-9_]+$/.test(s.publishableKey)?s:null;
}
export function payFlowFor(s,fetchImpl){
 const headers={apikey:s.serviceKey,'content-type':'application/json',...(s.serviceKey.startsWith('eyJ')?{authorization:'Bearer '+s.serviceKey}:{})};
 const store=async(name,args)=>{
  let r;try{r=await fetchImpl(s.base+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(args),signal:AbortSignal.timeout(10000)})}catch{throw new PayError('Records did not answer','retry')}
  if(!r.ok)throw new PayError('Records refused the request',r.status>=400&&r.status<500&&r.status!==408&&r.status!==429?'rejected':'retry');
  const text=await r.text();return text?JSON.parse(text):null;
 };
 return makePayFlow({store,stripe:makeStripeSandbox({secretKey:s.secretKey,platformAccountId:s.platform,fetchImpl})});
}
// Fixed wording only. Provider and database messages never reach the browser.
const PROBLEMS={
 changed:[409,'The total changed, so nothing was charged. Review the order again.'],
 review:[409,'An earlier payment for this order is being checked. Please do not pay another way yet.'],
 rejected:[422,'That could not be done. Refresh and check the order.'],
 retry:[503,'We could not finish checking. Check the payment status before trying again.'],
 ambiguous:[503,'We could not finish checking. Check the payment status before trying again.'],
 mismatch:[502,'This payment needs a review by Heart of Columbus.']
};
const ACTIONS={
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
  return json(200,{ok:true,...await action.run(payFlowFor(s,fetchImpl),user.id,b)});
 }catch(e){const kind=Object.hasOwn(PROBLEMS,e?.kind||'')?e.kind:'retry',[status,message]=PROBLEMS[kind];return fail(status,kind,message)}
}
export default req=>handlePay(req);
