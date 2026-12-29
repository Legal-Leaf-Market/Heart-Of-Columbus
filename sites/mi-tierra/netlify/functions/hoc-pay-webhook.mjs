// Sandbox notifications from connected merchant accounts. The signature is checked before
// anything is read, and the payment is then read back from the provider.
import {verifyStripeSandboxEvent} from '../lib/hoc-pay.mjs';
import {json,payFlowFor,paySettings} from './hoc-pay.mjs';
export const config={path:'/api/hoc-pay-webhook'};
const getEnv=k=>typeof Netlify!=='undefined'?Netlify.env.get(k):process.env[k];
export async function handlePayWebhook(req,{env=getEnv,fetchImpl=fetch}={}){
 if(req.method!=='POST')return json(405,{ok:false});
 const s=paySettings(env),webhookSecret=(env('HOC_PAY_STRIPE_TEST_WEBHOOK_SECRET')||'').split(',').map(x=>x.trim()).filter(Boolean);
 if(!s||!webhookSecret.length)return json(503,{ok:false});
 if(Number(req.headers.get('content-length')||0)>256000)return json(413,{ok:false});
 let event;try{event=verifyStripeSandboxEvent({rawBody:await req.text(),signature:req.headers.get('stripe-signature'),webhookSecret,platformAccountId:s.platform})}catch{return json(400,{ok:false})}
 // Anything but success asks the provider to deliver it again later.
 try{return json(200,{ok:true,...await payFlowFor(s,fetchImpl).handleEvent(event)})}catch{return json(503,{ok:false})}
}
export default req=>handlePayWebhook(req);
