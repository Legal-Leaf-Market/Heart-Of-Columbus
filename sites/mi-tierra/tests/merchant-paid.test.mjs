import test from 'node:test';import assert from 'node:assert/strict';
import {handleMerchantPaid} from '../netlify/functions/merchant-paid.mjs';
import {handleMerchantDelivery} from '../netlify/functions/merchant-delivery.mjs';
import {cents,readNotice} from '../netlify/lib/shopify-notice.mjs';
import {checkoutLines} from '../app/merchant-checkout.mjs';
import {shopifySimulator} from './fixtures/shopify-simulator.mjs';
const secret='pretend-signing-secret-only',shop='cookie-test.myshopify.com',store=shopifySimulator({secret,shop});
const c={code:'HOC-0123456789AB',food_cents:2700,discount_cents:300,tax_cents:189,driver_fee_cents:1050,hoc_fee_cents:100,tip_cents:500,total_cents:4539};
const settings={HOC_PAID_NOTICE_ENABLED:'true',HOC_PAID_NOTICE_SECRET:secret,HOC_PAID_NOTICE_SHOP:shop,HOC_PAID_NOTICE_MERCHANT:'cookie-paradise',MT_SUPABASE_URL:'https://db.example',MT_SUPABASE_SERVICE_KEY:'server-only'};
const send=async(req,{env={},db=()=>Response.json({result:'confirmed'})}={})=>{const calls=[],e={...settings,...env};const r=await handleMerchantPaid(req,{env:k=>e[k],fetchImpl:async(url,o)=>{calls.push({url,body:JSON.parse(o.body)});return db()}});return {status:r.status,...await r.json(),calls}};
const read=(o,topic='orders/paid')=>readNotice(topic,o,Buffer.from('x'));
test('closed unless every setting is present',async()=>{for(const k of Object.keys(settings)){const r=await send(store.paid(store.order(c)),{env:{[k]:undefined}});assert.deepEqual([r.status,r.calls.length],[503,0],k)}});
test('a wrong signature, a wrong store, a changed body and a missing signature never reach the database',async()=>{
 const good=store.paid(store.order(c)),body=(await good.clone().text()).replace('"45.39"','"1.00"');
 for(const req of [store.paid(store.order(c),{key:'another-pretend-secret'}),store.paid(store.order(c),{from:'other.myshopify.com'}),new Request(good.url,{method:'POST',headers:good.headers,body}),new Request(good.url,{method:'POST',body:'{}'})]){const r=await send(req);assert.deepEqual([r.status,r.calls.length],[401,0])}
});
test('the merchant comes from the server settings, and no customer detail is passed on',async()=>{
 const r=await send(store.paid(store.order(c,{p_merchant:'apna-kitchen',email:'guest@example.test',customer:{first_name:'Sample'},shipping_address:{address1:'12 Fictional Street'},note_attributes:[{name:'hoc_click',value:'abc'}]})));
 assert.equal(r.status,200);assert.ok(r.calls[0].url.endsWith('/rpc/hoc_merchant_notice'));assert.equal(r.calls[0].body.p_merchant,'cookie-paradise');assert.doesNotMatch(JSON.stringify(r.calls[0].body),/guest@|Sample|Fictional|hoc_click|apna/);
});
test('ordinary shop orders and other topics are ignored; a database failure asks for a repeat',async()=>{
 const other=store.order(c);other.line_items=other.line_items.slice(0,1);other.note_attributes=[{name:'hoc_click',value:'abc'}];assert.deepEqual([(await send(store.paid(other))).result,(await send(store.paid(other))).calls.length],['ignored',0]);
 assert.equal((await send(store.notice('products/update',{id:1}))).result,'ignored');assert.equal((await send(store.transaction(store.order(c),{status:'failure'}))).result,'ignored');
 assert.equal((await send(store.paid(store.order(c)),{db:()=>new Response(null,{status:500})})).status,503);
});
test('the paid order is read back to the exact cent',()=>{const x=read(store.order(c));assert.equal(x.clean,true);for(const k of Object.keys(c))assert.equal(x[k],c[k],k);assert.deepEqual(checkoutLines({...c,tip_cents:0}).map(l=>l.kind),['driver','hoc'])});
test('anything unclear on the order is never clean',()=>{
 const change=(name,fn)=>{const o=store.order(c);fn(o);const x=read(o);assert.ok(x===null||x.clean===false||x.total_cents!==c.total_cents||x.food_cents!==c.food_cents||x.tip_cents!==c.tip_cents||x.driver_fee_cents!==c.driver_fee_cents||x.hoc_fee_cents!==c.hoc_fee_cents,name)};
 const fee=(o,t)=>o.line_items.find(l=>l.title.startsWith(t));
 change('second HOC fee',o=>o.line_items.push({...fee(o,'HOC software')}));change('two of the fee',o=>{fee(o,'HOC software').quantity=2});change('discounted driver fee',o=>{fee(o,'HOC driver').discount_allocations=[{amount:'1.00'}]});
 change('not paid',o=>{o.financial_status='partially_paid'});change('money outstanding',o=>{o.total_outstanding='1.00'});change('shipping added',o=>{o.shipping_lines=[{price:'5.00'}]});change('edited total',o=>{o.current_total_price='40.00'});
 change('tax included',o=>{o.taxes_included=true});change('extra tip',o=>{o.total_tip_received='2.00'});change('two codes',o=>{o.line_items.push({title:'Driver tip HOC-FFFFFFFFFFFF',quantity:1,price:'1.00'})});change('gift card',o=>{o.line_items[0].gift_card=true});change('odd money',o=>{o.total_price='4.5e1'});
});
test('money is read as text, never guessed',()=>{for(const [v,w] of [['10.50',1050],['0',0],['7.5',750],['1.005',null],['-1.00',null],['1e3',null],['',null],[null,null],['1,000.00',null]])assert.equal(cents(v),w,String(v))});
test('a refund counts as food only when the money matches the food lines to the cent',()=>{
 const o=store.order(c),food=o.line_items[0],of=(cents,lines,change)=>readNotice('refunds/create',store.refund(o,cents,lines,change),Buffer.from('y'));
 const ok=of(507,[food],{tax:7});assert.deepEqual([ok.food_only,ok.amount_cents,ok.food_cents,ok.tax_cents],[true,507,500,7]);
 const line=(subtotal,total_tax)=>[{line_item_id:food.id,quantity:1,subtotal,total_tax,line_item:{title:food.title}}],pay=x=>[{kind:'refund',status:'success',amount:'5.00',currency:'USD',test:true,...x}];
 const big=of(3450,[food],{refund_line_items:line('1.00','0.07')});assert.deepEqual([big.food_only,big.amount_cents],[false,3450],'$34.50 back on a $1.00 food line is not a food refund');
 for(const [why,x] of [['a fee line',of(1050,[o.line_items[1]])],['every line',of(4539,o.line_items)],['no lines',of(500,[])],['an adjustment',of(500,[food],{order_adjustments:[{amount:'-1.00'}]})],['shipping',of(500,[food],{refund_shipping_lines:[{id:1}]})],['no line amounts',of(500,[food],{refund_line_items:line(undefined,undefined)})],['another currency',of(500,[food],{transactions:pay({currency:'CAD'})})]])assert.equal(x.food_only,false,why);
 for(const status of ['pending','failure','error']){const x=of(500,[food],{transactions:pay({status})});assert.deepEqual([x.food_only,x.amount_cents],[false,0],status)}
 const mixed=of(500,[food],{transactions:[...pay(),...pay({status:'pending'})]});assert.deepEqual([mixed.food_only,mixed.amount_cents],[false,500]);
 assert.deepEqual([of(0,[food]).food_only,of(500,[food],{transactions:[]}).amount_cents],[false,0]);
});
test('signed merchants must send every amount, and the server recalculates the total',async()=>{
 const data={merchant:'cookie-paradise',action:'submit',externalRef:'D12',requestId:'550e8400-e29b-41d4-a716-446655440000',customerName:'Sample Name',customerPhone:'+18125550123',subtotalCents:2700,pickupTime:'2026-12-28T16:30:00Z',deliveryAddress:'123 Example St',deliveryCity:'Columbus',deliveryZip:'47201',confirmedDeliveryFeeCents:1150,discountCents:300,taxCents:189,tipCents:500,confirmedTotalCents:4539};
 const go=async(change,proof='signed')=>{let order;const r=await handleMerchantDelivery(new Request('https://example.test/api/merchant-delivery',{method:'POST',headers:{origin:'https://example.test','content-type':'application/json',authorization:'Bearer staff'},body:JSON.stringify({...data,...change})}),{now:Date.parse('2026-12-28T16:00:00Z'),env:k=>({MT_SUPABASE_URL:'https://db.example',MT_SUPABASE_ANON_KEY:'a',MT_SUPABASE_SERVICE_KEY:'s',MT_GOOGLE_ROUTES_KEY:'r',HOC_EXTERNAL_INTAKE_ENABLED:'true',MT_DELIVERY_PAYMENT_READY:'true'})[k],
  fetchImpl:async(url,o)=>url.endsWith('/user')?Response.json({id:'staff',email_confirmed_at:'x'}):url.endsWith('/hoc_merchant_config')?Response.json({merchant_id:'cookie-paradise',pickup_address:'Origin',intake_enabled:true,price_version:'v2',payment_proof:proof}):url.includes('googleapis')?Response.json({routes:[{distanceMeters:7644}]}):(order=JSON.parse(o.body).p_order,Response.json({order_number:1}))});return {status:r.status,order}};
 const ok=await go({});assert.equal(ok.status,200);assert.deepEqual([ok.order.discount_cents,ok.order.tax_cents,ok.order.tip_cents],[300,189,500]);
 for(const x of [{tipCents:undefined},{tipCents:-1},{tipCents:20001},{taxCents:1.5},{discountCents:'300'}])assert.equal((await go(x)).status,422);assert.equal((await go({confirmedTotalCents:4538})).status,409);
 assert.equal(Object.hasOwn((await go({},'staff')).order,'tip_cents'),false);
});
