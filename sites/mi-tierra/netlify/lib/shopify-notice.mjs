// Reads one signed notice from a merchant's own Shopify store. No Shopify account, key or app is
// used here, and nothing is sent to Shopify. Field names follow Shopify's order webhooks and still
// need checking against one real test order from a development store.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {CODE,TITLES} from '../../app/merchant-checkout.mjs';
export const TOPICS={'orders/paid':'paid','order_transactions/create':'transaction','orders/cancelled':'cancelled','refunds/create':'refunded'};
// Only the body is signed. Headers such as the topic, the time and the event id are not, so nothing
// below trusts them beyond choosing how to read the body.
export function signed(raw,header,secret){
 if(!secret||typeof header!=='string')return false;
 const got=Buffer.from(header,'base64'),want=createHmac('sha256',secret).update(raw).digest();
 return got.length===want.length&&timingSafeEqual(got,want);
}
// Money arrives as text. Anything that is not plain dollars and cents becomes null, never a guess.
export function cents(v){const m=/^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(typeof v==='number'?String(v):v??'');return m?Number(m[1])*100+Number((m[2]||'').padEnd(2,'0')):null}
const sum=list=>list.reduce((a,x)=>a===null||x===null?null:a+x,0);
const list=v=>Array.isArray(v)?v:[],id=v=>/^\d{1,20}$/.test(String(v??''))?String(v):null;
const when=v=>{const t=Date.parse(v);return Number.isFinite(t)?new Date(t).toISOString():null};
const codeIn=lines=>{const found=new Set(lines.flatMap(l=>String(l?.title??'').match(new RegExp(CODE,'g'))||[]));return found.size===1?[...found][0]:found.size?'mixed':null};
function paid(b){
 const lines=list(b.line_items),code=codeIn(lines);if(!code)return null;
 const off=l=>sum(list(l.discount_allocations).map(x=>cents(x.amount))),used=new Set();let clean=code!=='mixed';
 const fee=kind=>{const mine=lines.filter(l=>l.title===TITLES[kind]+' '+code);mine.forEach(l=>used.add(l));if(!mine.length)return 0;if(mine.length>1||mine[0].quantity!==1||off(mine[0])!==0)clean=false;return cents(mine[0].price)};
 const driver=fee('driver'),hoc=fee('hoc'),tip=fee('tip');
 const food=sum(lines.filter(l=>!used.has(l)).map(l=>{const p=cents(l.price),o=off(l);if(l.gift_card||!Number.isSafeInteger(l.quantity)||l.quantity<1)clean=false;return p===null||o===null?null:p*l.quantity-o}));
 const total=cents(b.total_price),amounts={food_cents:food,discount_cents:cents(b.total_discounts??'0'),tax_cents:cents(b.total_tax??'0'),driver_fee_cents:driver,hoc_fee_cents:hoc,tip_cents:sum([tip,cents(b.total_tip_received??'0')]),total_cents:total};
 clean&&=Object.values(amounts).every(v=>v!==null)&&b.financial_status==='paid'&&b.taxes_included!==true&&cents(b.current_total_price??b.total_price)===total&&cents(b.total_outstanding??'0')===0
  &&sum(list(b.shipping_lines).map(l=>cents(l.price)))===0&&(b.presentment_currency??b.currency)===b.currency;
 return {code:code==='mixed'?null:code,...amounts,clean,currency:b.currency??null,name:String(b.name??'').replace(/[^A-Za-z0-9-]/g,'').slice(0,20)||null,gateways:list(b.payment_gateway_names).map(String).slice(0,10),paid_at:when(b.processed_at),cancelled:!!b.cancelled_at||list(b.refunds).length>0};
}
const READ={
 paid,
 // Proof that a payment service took money. Marking an order paid by hand has the gateway "manual".
 transaction:b=>['sale','capture'].includes(b.kind)&&b.status==='success'?{amount_cents:cents(b.amount),currency:b.currency??null,gateways:[String(b.gateway??'')],event:id(b.id)}:null,
 cancelled:b=>b.cancelled_at?{}:null,
 refunded:b=>{const items=list(b.refund_line_items),back=list(b.transactions).filter(t=>t.kind==='refund'&&t.status==='success');
  return {event:id(b.id),amount_cents:sum(back.map(t=>cents(t.amount))),
   // Food alone leaves the delivery funded. Anything else, or anything unclear, does not.
   food_only:items.length>0&&!list(b.order_adjustments).length&&items.every(x=>x.line_item?.title&&!CODE.test(x.line_item.title))}},
};
export function readNotice(topic,body,raw){
 const kind=TOPICS[topic];if(!kind||!body||typeof body!=='object'||Array.isArray(body))return null;
 const order=id(['transaction','refunded'].includes(kind)?body.order_id:body.id),x=READ[kind](body);if(!order||!x)return null;
 const test=kind==='refunded'?list(body.transactions).every(t=>t.test===true):body.test===true;
 return {kind,order_ref:order,digest:createHash('sha256').update(raw).digest('hex'),test,at:when(body.updated_at??body.processed_at??body.created_at),...x};
}
