// The pretend Cookie Paradise counter. It runs the real tablet endpoint and the real notice reader
// against practice records. Distances come from a fixed list and Shopify is simulated in this file,
// so no map, shop, card or message service is ever called.
import {randomBytes} from 'node:crypto';
import {handleMerchantDelivery} from '../../mi-tierra/netlify/functions/merchant-delivery.mjs';
import {handleMerchantPaid} from '../../mi-tierra/netlify/functions/merchant-paid.mjs';
import {shopifySimulator} from '../../mi-tierra/tests/fixtures/shopify-simulator.mjs';
export const MERCHANT='practice-cookie',ROBOT='a0000000-0000-4000-8000-000000000029';
export const MERCHANT_RPC=new Set(['hoc_staff_for','hoc_merchant_config','hoc_merchant_checkouts','hoc_payment_action','mt_delivery_action']);
export const PLACES={'1 Practice Lane':3218,'2 Practice Lane':7644,'3 Practice Lane':12070,'4 Practice Lane':12071,'5 Practice Lane':16093,'6 Practice Lane':16094};
const SAMPLE={name:'Practice Guest',phone:'+18125550188',city:'Columbus',zip:'47201'};
const wrong=text=>Object.assign(Error(text),{say:text});
export function makeCookie({pool,rpc,service}){
 const secret=randomBytes(32).toString('hex'),shop='cookie-practice.myshopify.com',store=shopifySimulator({secret,shop}),base='https://records.practice.test';
 const env={MT_SUPABASE_URL:base,MT_SUPABASE_ANON_KEY:'practice',MT_SUPABASE_SERVICE_KEY:'practice',MT_GOOGLE_ROUTES_KEY:'simulated',HOC_EXTERNAL_INTAKE_ENABLED:'true',MT_DELIVERY_PAYMENT_READY:'true',HOC_PAID_NOTICE_ENABLED:'true',HOC_PAID_NOTICE_SECRET:secret,HOC_PAID_NOTICE_SHOP:shop,HOC_PAID_NOTICE_MERCHANT:MERCHANT};
 const SERVICE=new Set(['hoc_external_request','hoc_merchant_notice']),USER=new Set(['hoc_merchant_config']);
 const net=who=>async(url,o)=>{const u=new URL(url);
  if(u.origin==='https://routes.googleapis.com'){const to=JSON.parse(o.body).destination.address.split(',')[0];return Response.json({routes:Object.hasOwn(PLACES,to)?[{distanceMeters:PLACES[to]}]:[]})}
  if(u.origin!==base)throw Error('The practice site calls no other service');
  if(u.pathname==='/auth/v1/user')return Response.json({id:who,email_confirmed_at:'2026-01-01'});
  const name=u.pathname.split('/').pop(),args=JSON.parse(o.body);
  try{if(SERVICE.has(name))return Response.json(await service(name,args));if(USER.has(name))return Response.json(await rpc('user',who,name,args));return Response.json({},{status:404})}catch(e){return Response.json({},{status:e.code==='42501'?403:400})}};
 const answer=async r=>({status:r.status,body:await r.json()});
 async function delivery(who,b){
  // Practice only: real people's details are turned away before anything is saved.
  if(b.merchant!==MERCHANT)return {status:403,body:{ok:false,error:'This login works for the test shop only.'}};
  if(b.deliveryNotes||!Object.hasOwn(PLACES,b.deliveryAddress)||b.deliveryCity!==SAMPLE.city||b.deliveryZip!==SAMPLE.zip||(b.action==='submit'&&(!/^TEST-[A-Z0-9-]{1,30}$/.test(b.externalRef||'')||b.customerName!==SAMPLE.name||b.customerPhone!==SAMPLE.phone)))return {status:422,body:{ok:false,error:'Practice site: use the sample customer, a sample address and an order reference that starts with TEST-. Do not type real details.'}};
  return answer(await handleMerchantDelivery(new Request('https://practice.test/api/merchant-delivery',{method:'POST',headers:{origin:'https://practice.test','content-type':'application/json',authorization:'Bearer practice'},body:JSON.stringify(b)}),{env:k=>env[k],fetchImpl:net(who)}));
 }
 const send=async req=>(await answer(await handleMerchantPaid(req,{env:k=>env[k],fetchImpl:net('')})));
 const mine=async id=>{const {rows:[k]}=await pool.query(`select k.*,s.body,d.status,d.attempt from mt_private.hoc_checkouts k join public.mi_tierra_deliveries d on d.order_id=k.order_id left join practice.shopify_orders s on s.order_id=k.order_id where k.order_id=$1::uuid and k.merchant_id=$2`,[id,MERCHANT]);if(!k)throw wrong('That order is not here.');return k};
 const keep=(id,body)=>pool.query('insert into practice.shopify_orders(order_id,body) values($1,$2) on conflict(order_id) do update set body=excluded.body',[id,JSON.stringify(body)]);
 const both=async(o,change)=>{await send(store.paid(o));return send(store.transaction(o,change))};
 const need=k=>{if(!k.body)throw wrong('Let the pretend customer pay first.');return k.body};
 const NOTICES={
  pay:async k=>{if(k.body)throw wrong('This order already has a pretend payment.');const o=store.order(k);await keep(k.order_id,o);return both(o)},
  again:async k=>send(store.paid(need(k))),
  second:async k=>{need(k);return both(store.order(k))},
  by_hand:async k=>{const o=store.order(k,{payment_gateway_names:['manual']});return both(o,{gateway:'manual'})},
  short:async k=>{const o=store.order(k),d=o.line_items.find(l=>l.title.startsWith('HOC driver'));d.price=((k.driver_fee_cents-100)/100).toFixed(2);o.total_price=o.current_total_price=((k.total_cents-100)/100).toFixed(2);return both(o)},
  late:async k=>{const t=new Date(Date.parse(k.expires_at)+60000).toISOString();return both(store.order(k,{processed_at:t}))},
  bad_signature:async k=>send(store.paid(store.order(k),{key:'not-the-right-secret'})),
  refund_food:async k=>{const o=need(k);return send(store.refunded(o,k.food_cents+k.tax_cents,[o.line_items[0]],{tax:k.tax_cents}))},
  refund_unclear:async k=>{const o=need(k);return send(store.refunded(o,k.food_cents,[o.line_items[0]],{order_adjustments:[{amount:'-1.00'}]}))},
  refund_all:async k=>{const o=need(k);return send(store.refunded(o,k.total_cents,o.line_items))},
  cancel:async k=>send(store.cancelled(need(k))),
 };
 async function robot(who,k){
  if(k.status!=='ready')throw wrong('Mark the order ready first.');
  const step=(person,event,attempt)=>rpc('user',person,'mt_delivery_action',{p_id:k.order_id,p_event:event,p_attempt:attempt,p_reason:null,p_confirm:true}),online=v=>rpc('user',ROBOT,'mt_driver_set_available',{p_available:v});
  await online(true);
  try{const a=(await step(who,'assigned',k.attempt)).attempt;await rpc('user',ROBOT,'mt_driver_offer',{p_id:k.order_id,p_attempt:a,p_accept:true});await step(ROBOT,'picked_up',a);await step(ROBOT,'handed_off',a)}finally{await online(false)}
 }
 async function board(){
  const {rows:orders}=await pool.query(`select k.order_id id,o.order_number,k.code,k.total_cents,k.driver_fee_cents,k.tip_cents,k.hoc_fee_cents,d.status,d.payment_status='confirmed' paid,d.payment_hold hold,s.order_id is not null has_payment,
   (select n.reason from mt_private.hoc_merchant_notices n where n.merchant_id=k.merchant_id and n.code=k.code order by n.received_at desc limit 1) reason,
   (select e.cents from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id where j.source_key='delivered:'||k.order_id and e.account='merchant_receivable') owed_cents
   from mt_private.hoc_checkouts k join public.mi_tierra_deliveries d on d.order_id=k.order_id join public.mi_tierra_orders o on o.id=k.order_id left join practice.shopify_orders s on s.order_id=k.order_id where k.merchant_id=$1 order by k.created_at desc limit 8`,[MERCHANT]);
  const {rows:[w]}=await pool.query(`select coalesce(sum(e.cents),0)::int owed from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where j.merchant_id=$1 and e.account='merchant_receivable'`,[MERCHANT]);
  return {orders,owed_cents:w.owed,sample:{...SAMPLE,places:Object.entries(PLACES).map(([address,meters])=>({address,miles:(meters/1609.344).toFixed(2)}))}};
 }
 async function act(who,b){
  try{
   if(b.action==='board')return {status:200,body:await board()};
   if(b.action==='robot'){await robot(who,await mine(b.id));return {status:200,body:{said:'The pretend driver delivered it.',...await board()}}}
   if(!Object.hasOwn(NOTICES,b.action))return {status:400,body:{error:'Invalid request.'}};
   const r=await NOTICES[b.action](await mine(b.id));
   return {status:200,body:{said:r.status===401?'Refused: the signature is wrong. Nothing changed.':'Pretend Shopify notice sent. Answer: '+(r.body.result||'refused')+'.',...await board()}};
  }catch(e){if(!e.say)console.error('cookie',b.action,e.code||'',e.message);return {status:409,body:{error:e.say||'That step is not possible right now. Refresh and try again.'}}}
 }
 // The tablet's own list, read as that person, so the database decides which rows they may see.
 async function orders(who,merchant){
  const c=await pool.connect();
  try{await c.query('begin');await c.query(`select set_config('request.jwt.claim.sub',$1,true)`,[who]);await c.query('set local role authenticated');
   const {rows}=await c.query(`select o.id,o.order_number,o.external_ref,o.customer_name,o.customer_phone,o.pickup_time,o.subtotal_cents,(select jsonb_build_object('address',d.address,'city',d.city,'zip',d.zip,'driver_fee_cents',d.driver_fee_cents,'hoc_fee_cents',d.hoc_fee_cents,'status',d.status,'attempt',d.attempt,'payment_status',d.payment_status,'payment_provider',d.payment_provider,'payment_reference',d.payment_reference,'payment_total_cents',d.payment_total_cents,'payment_delivery_cents',d.payment_delivery_cents,'payment_confirmed_at',d.payment_confirmed_at) from public.mi_tierra_deliveries d where d.order_id=o.id) mi_tierra_deliveries
    from public.mi_tierra_orders o where o.merchant_id=$1 and o.status in ('pending','accepted') and exists(select 1 from public.mi_tierra_deliveries d where d.order_id=o.id) order by o.pickup_time limit 50`,[merchant]);await c.query('commit');return rows;
  }catch(e){await c.query('rollback').catch(()=>{});throw e}finally{c.release()}
 }
 return {delivery,act,orders};
}
