import {createHmac} from 'node:crypto';
export const config={path:'/api/courier-assignments'};
const getEnv=k=>typeof Netlify!=='undefined'?Netlify.env.get(k):process.env[k];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const response=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-robots-tag':'noindex, nofollow','x-content-type-options':'nosniff'}});
function origin(value){
 const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error();
 return u.origin;
}
export async function handleCourierAssignments(req,{env=getEnv,fetchImpl=fetch,now=Date.now}={}){
 if(req.method!=='GET')return response({error:'Method not allowed'},405);
 // Feature disabled by default: no upstream calls or private data.
 if(env('HOC_COURIER_BRIDGE_ENABLED')!=='true')return response({enabled:false,assignments:[]});
 const authorization=req.headers.get('authorization');
 if(!authorization||!/^Bearer [^\s]{1,8192}$/.test(authorization))return response({error:'Unauthorized'},401);
 try{
  const hoc=origin(env('MT_SUPABASE_URL')),courier=origin(env('HOC_COURIER_ORIGIN')),anon=env('MT_SUPABASE_ANON_KEY'),secret=env('HOC_COURIER_BRIDGE_SIGNING_KEY');
  if(!anon||typeof secret!=='string'||! /^[0-9a-f]{64}$/.test(secret))throw Error();
  const headers={authorization,apikey:anon,'content-type':'application/json'};
  const options={headers,redirect:'error',signal:AbortSignal.timeout(10000),cache:'no-store'};
  const user=await fetchImpl(hoc+'/auth/v1/user',options);
  if(user.status===401||user.status===403)return response({error:'Unauthorized'},401);
  if(!user.ok)throw Error();
  const identity=await user.json();
  if(!identity||typeof identity.id!=='string'||!uuid.test(identity.id))return response({error:'Unauthorized'},401);
  const verified=await fetchImpl(hoc+'/rest/v1/rpc/mt_is_driver',{...options,method:'POST',body:'{}'});
  if(verified.status===401||verified.status===403)return response({error:'Unauthorized'},403);
  if(!verified.ok)throw Error();if(await verified.json()!==true)return response({error:'Unauthorized'},403);
  // Identity from HOC's verified auth response only; never trust caller IDs,
  // and never forward HOC bearer tokens or a Private Line service key.
  const timestamp=String(Math.floor(now()/1000));
  const signature=createHmac('sha256',Buffer.from(secret,'hex')).update('hoc-assignment-feed:v1\n'+timestamp+'\n'+identity.id).digest('hex');
  const upstream=await fetchImpl(courier+'/functions/v1/hoc-assignment-feed',{method:'POST',headers:{'content-type':'application/json','x-hoc-timestamp':timestamp,'x-hoc-signature':signature},body:JSON.stringify({driverId:identity.id}),redirect:'error',signal:AbortSignal.timeout(10000),cache:'no-store'});
  if(!upstream.ok)throw Error();
  const data=await upstream.json();if(!Array.isArray(data?.assignments)||data.assignments.length>100)throw Error();
  const ids=new Set();
  const assignments=data.assignments.map(x=>{
   if(!x||!uuid.test(x.sourceId)||ids.has(x.sourceId)||x.sourceRef!=='private-line:courier:'+x.sourceId||x.serviceLine!=='confidential_courier'||!['assigned','in_progress'].includes(x.status)||!(x.needBy===null||typeof x.needBy==='string'&&Number.isFinite(Date.parse(x.needBy)))||!Number.isSafeInteger(x.stopsTotal)||!Number.isSafeInteger(x.stopsDone)||x.stopsDone<0||x.stopsTotal<x.stopsDone)throw Error();
   ids.add(x.sourceId);
   return {sourceRef:x.sourceRef,sourceId:x.sourceId,serviceLine:x.serviceLine,status:x.status,needBy:x.needBy,stopsTotal:x.stopsTotal,stopsDone:x.stopsDone};
  });
  return response({enabled:true,assignments});
 }catch{return response({error:'Courier assignments unavailable'},503)}
}
export default req=>handleCourierAssignments(req);
