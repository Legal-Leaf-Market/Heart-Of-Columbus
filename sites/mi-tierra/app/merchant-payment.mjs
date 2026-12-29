// Shared POS-neutral controls. No card, checkout URL, credential or API key is collected.
import {money} from './pickup-core.mjs';
export const PROVIDERS=[['square','Square'],['clover','Clover'],['toast','Toast'],['shopify','Shopify'],['stripe','Stripe'],['other-pos','Other POS'],['other-merchant-processor','Other merchant processor']];
export const paid=d=>d?.payment_status==='confirmed';
export function cents(value){const s=String(value??'').trim();return /^\d{1,5}(\.\d{1,2})?$/.test(s)?Math.round(Number(s)*100):null}
export function confirmation(reference,provider,total,fee,expectedFee,subtotal,attested){
 const ref=String(reference??'').trim(),tc=cents(total),fc=cents(fee);
 if(!attested||!PROVIDERS.some(([key])=>key===provider)||!/^[A-Za-z0-9][A-Za-z0-9 ._:#-]{0,79}$/.test(ref)||/^[0-9 -]{13,23}$/.test(ref)||!Number.isInteger(tc)||tc<subtotal+expectedFee||tc>2000000||fc!==expectedFee)
  throw Error('Verify the merchant receipt, full payment and exact delivery fee. Do not enter card details.');
 return {p_action:'confirm',p_provider:provider,p_reference:ref,p_total_cents:tc,p_delivery_cents:fc};
}
const el=(parent,tag,text)=>{const node=document.createElement(tag);node.textContent=text??'';parent.append(node);return node};
export function renderPayment(parent,row,d,send,report){
 const box=el(parent,'section');box.className='payment-panel';box.setAttribute('aria-label','Merchant payment');
 const fee=d.driver_fee_cents+d.hoc_fee_cents,subtotal=row.subtotal_cents;
 el(box,'h4','Payment / Pago');
 const labels={awaiting:'Awaiting payment / Pendiente de pago',link_sent:'Payment link sent / Enlace enviado',confirmed:'Payment confirmed / Pago confirmado',legacy_unverified:'Historical payment unverified'};
 el(box,'p',labels[d.payment_status]||'Payment verification unavailable').className='payment-state';
 if(!Number.isInteger(subtotal)||!Number.isInteger(fee))return;
 el(box,'p','Food '+money(subtotal)+' + delivery '+money(fee)+' = '+money(subtotal+fee)+' before applicable tax.');
 if(paid(d)){el(box,'p','Confirmed '+money(d.payment_total_cents)+' · '+(PROVIDERS.find(([k])=>k===d.payment_provider)?.[1]||'Merchant POS')+' · Ref '+d.payment_reference);return}
 if(!['awaiting','link_sent'].includes(d.payment_status)||!['new','accepted','ready'].includes(d.status))return;
 el(box,'p','Send a secure link or invoice from your own POS. Check the actual payment in that system before confirming.');
 if(d.payment_status==='awaiting'){
  const sent=el(box,'button','Mark payment link sent / Enlace enviado');sent.type='button';
  sent.onclick=async()=>{sent.disabled=true;try{await send({p_action:'link_sent'})}catch(e){report(e.message)}finally{sent.disabled=false}};
 }
 const details=el(box,'details');el(details,'summary','Verify paid receipt / Confirmar pago');
 const f=el(details,'form');f.className='payment-form';
 const label=(text,tag,type,name)=>{const l=el(f,'label',text);const i=el(l,tag);if(type)i.type=type;i.name=name;i.required=true;return i};
 const select=label('Payment system / Sistema','select',null,'provider');select.append(new Option('Select your payment system',''));for(const [k,v] of PROVIDERS)select.append(new Option(v,k));
 const reference=label('POS receipt reference (not card number) / Referencia','input','text','reference');reference.maxLength=80;reference.autocomplete='off';
 const total=label('Actual total paid ($) / Total pagado','input','text','total');total.inputMode='decimal';total.placeholder='0.00';
 const deliveryFee=label('Actual delivery charge paid ($) / Tarifa pagada','input','text','fee');deliveryFee.inputMode='decimal';deliveryFee.placeholder=(fee/100).toFixed(2);
 const check=label('Verified full payment and delivery charge in merchant POS / Pago verificado','input','checkbox','verified');
 const submit=el(f,'button','Confirm paid / Confirmar pago');submit.type='submit';
 const error=el(f,'p','');error.setAttribute('role','status');
 f.onsubmit=async e=>{e.preventDefault();submit.disabled=true;error.textContent='';try{const args=confirmation(reference.value,select.value,total.value,deliveryFee.value,fee,subtotal,check.checked);await send(args)}catch(err){error.textContent=err.message;report(err.message)}finally{submit.disabled=false}};
}
