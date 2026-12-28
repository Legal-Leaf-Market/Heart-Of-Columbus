import {CATALOG,CATALOG_APPROVED,validatePickup} from '../../app/pickup-core.mjs';
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow'}});
const getEnv=k=>typeof Netlify!=='undefined'?Netlify.env.get(k):process.env[k];
export const config={path:'/api/pickup',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:30}};
export async function handlePickup(req,{env=getEnv,fetchImpl=fetch,now=Date.now(),approved=CATALOG_APPROVED,catalog=CATALOG}={}){
  const base=env('MT_SUPABASE_URL')?.replace(/\/+$/,''),key=env('MT_SUPABASE_SERVICE_KEY'),publicKey=env('MT_SUPABASE_ANON_KEY');
  const enabled=approved&&env('MT_ORDERING_ENABLED')==='true'&&!!(base&&key&&publicKey)&&Object.values(catalog).every(x=>Number.isInteger(x.priceCents)&&x.priceCents>0);
  if(req.method==='GET')return json(200,enabled?{enabled:true,catalog,supabaseUrl:base,anonKey:publicKey}:{enabled:false});
  if(req.method!=='POST')return json(405,{ok:false,error:'Method not allowed.'});
  if(!enabled)return json(503,{ok:false,error:'Online pickup is not available yet. Please call Mi Tierra.'});
  try{if(req.headers.get('origin')!==new URL(req.url).origin)return json(403,{ok:false,error:'Not allowed.'})}catch{return json(403,{ok:false,error:'Not allowed.'})}
  if(!req.headers.get('content-type')?.includes('application/json'))return json(415,{ok:false,error:'Invalid content type.'});
  const raw=await req.text();if(raw.length>12000)return json(413,{ok:false,error:'Order is too large.'});
  let body;try{body=JSON.parse(raw)}catch{return json(400,{ok:false,error:'Invalid order.'})}
  if(body?.company)return json(400,{ok:false,error:'Invalid order.'});
  const checked=validatePickup(body,{now,approved,catalog});if(!checked.ok)return json(422,checked);
  const headers={apikey:key,'content-type':'application/json'};if(key.startsWith('eyJ'))headers.authorization='Bearer '+key;
  try{
    const r=await fetchImpl(base+'/rest/v1/rpc/mt_place_order',{method:'POST',headers,body:JSON.stringify({p_order:checked.order})});
    if(!r.ok)return json(r.status===429?429:502,{ok:false,error:'Please call Mi Tierra if you cannot place your order.'});
    const x=await r.json();if(!x?.order_number)throw Error('Missing order number');
    return json(200,{ok:true,orderNumber:x.order_number,pickupTime:x.pickup_time});
  }catch{return json(502,{ok:false,error:'Please call Mi Tierra if you cannot place your order.'})}
}
export default req=>handlePickup(req);
