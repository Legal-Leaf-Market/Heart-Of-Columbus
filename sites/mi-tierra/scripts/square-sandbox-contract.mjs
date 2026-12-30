// Explicit opt-in contract test: creates fake-money fixtures on Square Sandbox only.
// Never use a production token or the restricted merchant adapter's token for fixture writes.
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {checkoutLines} from '../app/merchant-checkout.mjs';
import {driverFeeCents,HOC_FEE_CENTS} from '../app/delivery-pricing.mjs';
import {SQUARE_SANDBOX,SQUARE_VERSION,readSquareCandidate} from '../netlify/lib/square-proof.mjs';

const validId = x => typeof x==='string' && /^[A-Za-z0-9_-]{1,192}$/.test(x);
const money = amount => ({amount,currency:'USD'});
const check = (ok,stage) => { if(!ok)throw new Error(stage); };
export async function runSandboxContract({token,merchantId,locationId,fetchImpl=fetch,now=Date.now,uuid=randomUUID}={}){
 check(typeof token==='string'&&token.length>10&&!/\s/.test(token)&&validId(merchantId)&&validId(locationId),'configuration');
 const binding={mode:'sandbox',merchant:'practice-square',squareMerchantId:merchantId,locationId};
 const base=uuid(), code='HOC-'+base.replace(/-/g,'').slice(0,12).toUpperCase();
 const created=now(),quote={merchant_id:binding.merchant,code,created_at:new Date(created).toISOString(),expires_at:new Date(created+60*60*1000).toISOString(),distance_meters:1000,food_cents:2000,discount_cents:0,tax_cents:0,driver_fee_cents:driverFeeCents(1000),hoc_fee_cents:HOC_FEE_CENTS,tip_cents:200};
 quote.total_cents=quote.food_cents+quote.driver_fee_cents+quote.hoc_fee_cents+quote.tip_cents;
 // Only fixed, audited sandbox routes. No caller-controlled host, credential logging or redirect.
 async function api(method,path,body,key,stage){
  check((method==='GET'&&path==='/v2/locations/'+locationId)||(method==='POST'&&['/v2/orders','/v2/payments','/v2/refunds'].includes(path)),'route');
  const response=await fetchImpl(SQUARE_SANDBOX+path,{method,redirect:'error',headers:{authorization:'Bearer '+token,'Square-Version':SQUARE_VERSION,'content-type':'application/json',accept:'application/json'},signal:AbortSignal.timeout(15000),...(body?{body:JSON.stringify(body)}:{})});
  check(response.ok,stage+'_http');const json=await response.json();check(!json.errors?.length&&json[key],stage+'_body');return json[key];
 }
 // Resolve and verify merchant ownership BEFORE any sandbox charge simulation.
 const location=await api('GET','/v2/locations/'+locationId,null,'location','location');
 check(location.id===locationId&&location.merchant_id===merchantId&&location.country==='US'&&location.currency==='USD'&&location.status==='ACTIVE','location_mismatch');
 const line_items=[{name:'HOC sandbox food fixture',quantity:'1',base_price_money:money(quote.food_cents)},...checkoutLines(quote).map(l=>({name:l.title,quantity:'1',base_price_money:money(l.cents)}))];
 const order=await api('POST','/v2/orders',{idempotency_key:base+'-o',order:{location_id:locationId,reference_id:code,line_items}},'order','order');
 check(validId(order.id)&&order.location_id===locationId&&order.reference_id===code&&order.total_money?.amount===quote.total_cents&&order.total_money?.currency==='USD','order_mismatch');
 const payment=await api('POST','/v2/payments',{idempotency_key:base+'-p',source_id:'cnon:card-nonce-ok',amount_money:money(quote.total_cents),location_id:locationId,order_id:order.id,autocomplete:true},'payment','payment');
 check(validId(payment.id)&&payment.location_id===locationId&&payment.order_id===order.id&&payment.status==='COMPLETED','payment_mismatch');
 // The production-shaped reader independently re-fetches location, payment and order.
 const read=q=>readSquareCandidate({binding,quote:q,paymentId:payment.id,accessToken:token,fetchImpl,now:now()});
 const accepted=await read(quote);
 check(accepted.kind==='verified_candidate'&&accepted.test===true&&accepted.dispatchAllowed===false&&accepted.total_cents===quote.total_cents,'receipt_hold_'+(accepted.reason??'unexpected'));
 const changed=await read({...quote,total_cents:quote.total_cents+1});
 check(changed.kind==='hold'&&changed.reason==='invalid_quote'&&changed.dispatchAllowed===false,'changed_quote');
 const refund=await api('POST','/v2/refunds',{idempotency_key:base+'-r',payment_id:payment.id,amount_money:money(100),reason:'HOC sandbox receipt contract test'},'refund','refund');
 check(refund.payment_id===payment.id&&['PENDING','COMPLETED'].includes(refund.status)&&refund.amount_money?.amount===100&&refund.amount_money?.currency==='USD','refund_mismatch');
 // Refund visibility is asynchronous; bounded independent reads, never retry writes.
 let held;
 for(let i=0;i<5;i++){held=await read(quote);if(held.kind==='hold'&&held.reason==='refund_review')break;if(i<4)await new Promise(r=>setTimeout(r,1000));}
 check(held?.kind==='hold'&&held.reason==='refund_review'&&held.dispatchAllowed===false,'refund_not_visible');
 return {receipt:'PASS',alteredQuote:'PASS',refund:'PASS',totalCents:quote.total_cents,refundCents:100,dispatchAllowed:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==3||process.argv[2]!=='--create-fake-fixture'){console.error('Not run: explicit --create-fake-fixture required. Sandbox only.');process.exitCode=1;}
 else {
  try {const result=await runSandboxContract({token:process.env.SQUARE_SANDBOX_FIXTURE_TOKEN,merchantId:process.env.SQUARE_SANDBOX_EXPECTED_MERCHANT_ID,locationId:process.env.SQUARE_SANDBOX_TEST_LOCATION_ID});console.log(JSON.stringify(result));}
  catch {console.error('Sandbox contract failed. No token, raw receipt or API response is logged. Check sandbox fixture settings.');process.exitCode=1;}
 }
}
