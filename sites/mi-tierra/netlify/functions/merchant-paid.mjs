// Signed payment notices from one merchant's own Shopify store. Closed unless every setting is
// present. A notice can confirm or hold a delivery request. It never moves money.
import {readNotice,signed,TOPICS} from '../lib/shopify-notice.mjs';
export const config={path:'/api/merchant-paid'};
const getEnv=k=>typeof Netlify!=='undefined'?Netlify.env.get(k):process.env[k];
const reply=(status,result)=>Response.json(result?{result}:{},{status,headers:{'cache-control':'no-store','x-robots-tag':'noindex, nofollow'}});
export async function handleMerchantPaid(req,{env=getEnv,fetchImpl=fetch}={}){
 if(req.method!=='POST')return reply(405);
 const base=env('MT_SUPABASE_URL')?.replace(/\/+$/,''),key=env('MT_SUPABASE_SERVICE_KEY'),secret=env('HOC_PAID_NOTICE_SECRET'),shop=env('HOC_PAID_NOTICE_SHOP'),merchant=env('HOC_PAID_NOTICE_MERCHANT');
 // One store, one secret, one merchant. The sender can never name the merchant.
 if(env('HOC_PAID_NOTICE_ENABLED')!=='true'||!base||!key||!secret||secret.length<16||!shop||!/^[a-z0-9-]{1,80}$/.test(merchant||''))return reply(503);
 const raw=Buffer.from(await req.arrayBuffer());if(raw.length>1000000)return reply(413);
 if(!signed(raw,req.headers.get('x-shopify-hmac-sha256'),secret)||req.headers.get('x-shopify-shop-domain')!==shop)return reply(401);
 const topic=req.headers.get('x-shopify-topic');if(!Object.hasOwn(TOPICS,topic||''))return reply(200,'ignored');
 let body;try{body=JSON.parse(raw.toString('utf8'))}catch{return reply(400)}
 const notice=readNotice(topic,body,raw);if(!notice)return reply(200,'ignored');
 const headers={apikey:key,'content-type':'application/json',...(key.startsWith('eyJ')?{authorization:'Bearer '+key}:{})};
 // A failure here asks Shopify to send the same notice again. Repeats are safe.
 try{const r=await fetchImpl(base+'/rest/v1/rpc/hoc_merchant_notice',{method:'POST',headers,body:JSON.stringify({p_merchant:merchant,p_notice:notice}),signal:AbortSignal.timeout(4000)});
  if(!r.ok)return reply(503);const v=await r.json();return reply(200,v.result)}catch{return reply(503)}
}
export default req=>handleMerchantPaid(req);
