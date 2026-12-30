// Square sandbox read-only evidence adapter. No HTTP handler, payment writes, DB or dispatch.
// The caller must supply a server-owned merchant/location binding and an immutable HOC quote.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {CODE,checkoutLines,TITLES} from '../../app/merchant-checkout.mjs';
import {HOC_FEE_CENTS,MAX_TIP_CENTS,ON_DEMAND_METERS,driverFeeCents} from '../../app/delivery-pricing.mjs';

export const SQUARE_VERSION='2026-12-16';
export const SQUARE_SANDBOX='https://connect.squareupsandbox.com';
export const SQUARE_READ_SCOPES=Object.freeze(['MERCHANT_PROFILE_READ','ORDERS_READ','PAYMENTS_READ']);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,192}$/.test(v);
const cents=v=>Number.isSafeInteger(v)&&v>=0&&v<=100_000_000;
const usd=v=>v?.currency==='USD'&&cents(v.amount)?v.amount:null;
const optionalZero=v=>v===undefined?0:usd(v);
const arr=v=>Array.isArray(v)?v:null;
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d\d:\d\d)$/.test(v)?Date.parse(v):NaN;
const hash=(...values)=>createHash('sha256').update(JSON.stringify(values)).digest('hex');
const hold=reason=>({kind:'hold',reason,test:true,dispatchAllowed:false});
const codeValid=v=>typeof v==='string'&&v.length===16&&CODE.test(v);
const bindingValid=b=>b?.mode==='sandbox'&&/^[a-z0-9-]{1,80}$/.test(b.merchant??'')&&id(b.squareMerchantId)&&id(b.locationId);
const feeFields=['driver_fee_cents','hoc_fee_cents','tip_cents'];
const qFields=['food_cents','discount_cents','tax_cents',...feeFields,'total_cents'];

export function squareWebhookHint(raw,signature,{secret,notificationUrl,binding}={}){
 if(!bindingValid(binding)||typeof secret!=='string'||!secret||typeof notificationUrl!=='string'||!notificationUrl.startsWith('https://')||
    !Buffer.isBuffer(raw)||raw.length>1_000_000||typeof signature!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(signature))return null;
 const got=Buffer.from(signature,'base64'),want=createHmac('sha256',secret).update(notificationUrl).update(raw).digest();
 if(got.length!==want.length||!timingSafeEqual(got,want))return null;
 let e;try{e=JSON.parse(raw.toString('utf8'))}catch{return null}
 if(e?.merchant_id!==binding.squareMerchantId||!id(e.event_id))return null;
 const p=e.data?.object?.payment,r=e.data?.object?.refund;
 if(['payment.created','payment.updated'].includes(e.type)&&id(p?.id)&&e.data.id===p.id&&p.location_id===binding.locationId)
  return {kind:'payment_hint',eventId:e.event_id,paymentId:p.id,test:true};
 if(['refund.created','refund.updated'].includes(e.type)&&id(r?.id)&&e.data.id===r.id&&id(r.payment_id)&&r.location_id===binding.locationId)
  return {kind:'refund_hint',eventId:e.event_id,paymentId:r.payment_id,refundId:r.id,test:true};
 return null;
}

// Fee lines are the exact HOC checkout titles, not an independently calculated price.
// Merchant tax stays in Square; all line taxes reconcile to the quote total. Native Square tips,
// split tenders, service charges, gift cards, unclear refunds and incomplete captures are held.
export function verifySquareEvidence({binding,quote,location,order,payment,now=Date.now()}={}){
 if(!bindingValid(binding))return hold('sandbox_only');
 if(!quote||quote.merchant_id!==binding.merchant||!codeValid(quote.code)||!qFields.every(k=>cents(quote[k]))||
    quote.hoc_fee_cents!==HOC_FEE_CENTS||quote.food_cents<1||quote.food_cents>1_000_000||quote.discount_cents>1_000_000||quote.tax_cents>200_000||quote.tip_cents>MAX_TIP_CENTS||
    !Number.isSafeInteger(quote.distance_meters)||quote.distance_meters<0||quote.distance_meters>ON_DEMAND_METERS||quote.driver_fee_cents!==driverFeeCents(quote.distance_meters)||quote.total_cents!==quote.food_cents+quote.tax_cents+quote.driver_fee_cents+quote.hoc_fee_cents+quote.tip_cents)
  return hold('invalid_quote');
 if(location?.id!==binding.locationId||location.merchant_id!==binding.squareMerchantId||location.currency!=='USD'||location.country!=='US'||location.status!=='ACTIVE')
  return hold('location_mismatch');
 if(!id(order?.id)||!id(payment?.id)||order.location_id!==binding.locationId||payment.location_id!==binding.locationId||
    payment.order_id!==order.id||order.reference_id!==quote.code)return hold('order_mismatch');
 if(order.state!=='COMPLETED'||payment.status!=='COMPLETED'||payment.source_type!=='CARD'||payment.card_details?.status!=='CAPTURED')
  return hold('not_captured');
 const captured=date(payment.card_details?.card_payment_timeline?.captured_at),created=date(quote.created_at),expires=date(quote.expires_at);
 if(![captured,created,expires,now].every(Number.isFinite)||expires<=created||captured<created||captured>expires||captured>now)
  return hold('capture_outside_quote');
 if(optionalZero(payment.refunded_money)!==0||payment.refund_ids!==undefined&&(!arr(payment.refund_ids)||payment.refund_ids.length)||
    order.returns!==undefined&&(!arr(order.returns)||order.returns.length)||order.refunds!==undefined&&(!arr(order.refunds)||order.refunds.length))
  return hold('refund_review');
 if(optionalZero(payment.tip_money)!==0||optionalZero(order.total_tip_money)!==0||optionalZero(payment.app_fee_money)!==0||
    optionalZero(order.total_service_charge_money)!==0||order.service_charges!==undefined&&(!arr(order.service_charges)||order.service_charges.length))
  return hold('extra_charge_or_tip');
 if(usd(payment.amount_money)!==quote.total_cents||usd(payment.total_money)!==quote.total_cents||usd(order.total_money)!==quote.total_cents||
    optionalZero(order.net_amount_due_money)!==0||order.net_amounts!==undefined&&usd(order.net_amounts?.total_money)!==quote.total_cents||
    usd(order.total_tax_money)!==quote.tax_cents||usd(order.total_discount_money)!==quote.discount_cents)
  return hold('total_mismatch');
 const tenders=arr(order.tenders);
 if(!tenders||tenders.length!==1||tenders[0]?.payment_id!==payment.id||tenders[0].location_id!==binding.locationId||tenders[0].type!=='CARD'||
    usd(tenders[0].amount_money)!==quote.total_cents||optionalZero(tenders[0].tip_money)!==0)return hold('tender_mismatch');
 const lines=arr(order.line_items);if(!lines||!lines.length||lines.length>200)return hold('line_mismatch');
 const expected=new Map(checkoutLines(quote).map(x=>[x.title,x.cents])),seen=new Set(),uids=new Set();
 let food=0,tax=0,discount=0,total=0;
 for(const l of lines){
  if(!id(l?.uid)||uids.has(l.uid)||typeof l.name!=='string')return hold('line_mismatch');uids.add(l.uid);
  const gross=usd(l.gross_sales_money),off=usd(l.total_discount_money),taxed=usd(l.total_tax_money),lineTotal=usd(l.total_money);
  if([gross,off,taxed,lineTotal].some(x=>x===null)||off>gross||lineTotal!==gross-off+taxed||optionalZero(l.total_service_charge_money)!==0)
   return hold('line_money_mismatch');
  if(expected.has(l.name)){
   if(seen.has(l.name)||l.quantity!=='1'||gross!==expected.get(l.name)||off!==0||
      usd(l.base_price_money)!==gross||l.modifiers!==undefined&&(!arr(l.modifiers)||l.modifiers.length))return hold('fee_line_mismatch');
   seen.add(l.name);
  }else{
   if(CODE.test(l.name)||Object.values(TITLES).some(t=>l.name.startsWith(t))||l.item_type==='GIFT_CARD'||!/^\d+$/.test(l.quantity??'')||Number(l.quantity)<1)
    return hold('unrecognized_line');
   food+=gross-off;
  }
  tax+=taxed;discount+=off;total+=lineTotal;
 }
 if(seen.size!==expected.size||food!==quote.food_cents||tax!==quote.tax_cents||discount!==quote.discount_cents||total!==quote.total_cents)
  return hold('line_totals_mismatch');
 // No card, customer, address, receipt URL, token or raw response leaves this function.
 // These are candidates for a later transactional DB gate, never a receipt or dispatch authorization.
 return {kind:'verified_candidate',provider:'square',test:true,dispatchAllowed:false,merchant:binding.merchant,
  code:quote.code,orderHash:hash('square','sandbox',binding.squareMerchantId,binding.locationId,order.id),
  paymentHash:hash('square','sandbox',binding.squareMerchantId,binding.locationId,payment.id),
  capturedAt:new Date(captured).toISOString(),...Object.fromEntries(qFields.map(k=>[k,quote[k]]))};
}

// Only GET against the compile-time sandbox origin. Never follows redirects (token safety).
// No retry on unknown results, no API writes, no credential logging, no exposed endpoints.
export async function readSquareCandidate({binding,quote,paymentId,accessToken,fetchImpl=fetch,now=Date.now()}={}){
 if(!bindingValid(binding)||!id(paymentId)||typeof accessToken!=='string'||!accessToken||/\s/.test(accessToken))return hold('sandbox_only');
 async function get(path,key){
  const r=await fetchImpl(SQUARE_SANDBOX+path,{method:'GET',redirect:'error',headers:{authorization:'Bearer '+accessToken,'Square-Version':SQUARE_VERSION,accept:'application/json'},signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw Error('read_failed');
  const j=await r.json();if(!j?.[key]||j.errors?.length)throw Error('read_failed');return j[key];
 }
 try{
  const location=await get('/v2/locations/'+encodeURIComponent(binding.locationId),'location');
  if(location.id!==binding.locationId||location.merchant_id!==binding.squareMerchantId||location.status!=='ACTIVE'||location.currency!=='USD'||location.country!=='US')return hold('location_mismatch');
  const payment=await get('/v2/payments/'+encodeURIComponent(paymentId),'payment');
  if(payment.id!==paymentId||payment.location_id!==binding.locationId||!id(payment.order_id))return hold('order_mismatch');
  const order=await get('/v2/orders/'+encodeURIComponent(payment.order_id),'order');
  return verifySquareEvidence({binding,quote,location,order,payment,now});
 }catch{return hold('provider_unavailable')}
}
