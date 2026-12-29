// The exact lines a merchant puts on its own draft order, and how the tablet shows them.
// The server reads the same titles back from the signed payment notice, so they live in one place.
import {money} from './pickup-core.mjs';
export const CODE=/HOC-[0-9A-F]{12}/;
export const TITLES={driver:'HOC driver delivery fee',hoc:'HOC software fee',tip:'Driver tip'};
export const checkoutLines=c=>[['driver',c.driver_fee_cents],['hoc',c.hoc_fee_cents],['tip',c.tip_cents]].filter(([,cents])=>cents>0).map(([kind,cents])=>({kind,title:TITLES[kind]+' '+c.code,cents}));
const REASONS={amount_mismatch:'The amounts paid do not match this request.',manual_payment:'It was not a verified card payment in Shopify.',quote_expired:'It was paid after the fees expired.',paid_before_quote:'It was paid before this request was made.',stale:'The payment notice is too old.',live_closed:'Real payments are not open yet.',second_payment:'A second payment arrived for the same request.',order_reused:'That Shopify order was already used.',refunded_or_cancelled:'It was refunded or cancelled first.',delivery_closed:'This request was already closed.',no_match:'No request has this code.',refund_due:'This paid order was cancelled. Refund the customer in Shopify.'};
export const reasonText=r=>REASONS[r]||'Please check this order.';
const el=(p,tag,text)=>{const n=document.createElement(tag);n.textContent=text??'';p.append(n);return n};
export function renderCheckout(parent,c,now=Date.now()){
 const box=el(parent,'section');box.className='payment-panel';box.setAttribute('aria-label','Merchant payment');
 el(box,'h4','Payment · '+c.code);
 const expired=Date.parse(c.expires_at)<=now;
 el(box,'p',c.hold?'On hold: '+(c.hold==='cancelled'?'the Shopify order was cancelled':'delivery money was refunded')+'. Do not send this order out.':c.paid?'Paid. Confirmed by signed Shopify notices.':c.review?'Needs a check. '+reasonText(c.review):expired?'These fees expired. Do not collect payment. Cancel this request and start a new one.':'Waiting for Shopify to confirm the payment.').className='payment-state';
 if(!c.paid&&!expired&&!c.review){
  el(box,'p','Add these exact lines to your Shopify draft order, one of each. Never discount them. Keep your store\'s own tax settings. The total tax in Shopify must be '+money(c.tax_cents)+', or the payment will not match. Then collect payment before '+new Date(c.expires_at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+'.');
  const list=el(box,'ul');for(const line of checkoutLines(c))el(list,'li',line.title+' · '+money(line.cents));
 }
 el(box,'p','Food after discounts '+money(c.food_cents)+' + tax '+money(c.tax_cents)+' + delivery '+money(c.driver_fee_cents)+' + HOC '+money(c.hoc_fee_cents)+' + tip '+money(c.tip_cents)+' = '+money(c.total_cents));
 if(c.refunded_cents>0)el(box,'p','Refunded in Shopify: '+money(c.refunded_cents));
}
export function renderAttention(parent,items){
 parent.replaceChildren();parent.hidden=!items?.length;if(!items?.length)return;
 el(parent,'h3','Payments to check in Shopify');const list=el(parent,'ul');
 for(const x of items)el(list,'li',[x.code,x.total_cents>0?money(x.total_cents):'',reasonText(x.reason)].filter(Boolean).join(' · '));
}
