// A pretend Shopify store for tests and the practice site. It signs notices with a throwaway secret
// and never calls Shopify. Field names follow Shopify's order webhooks.
import {createHmac} from 'node:crypto';
import {checkoutLines} from '../../app/merchant-checkout.mjs';
export function shopifySimulator({secret,shop,now=()=>Date.now()}){
 let n=Number(String(now()).slice(-9))*10;const d=c=>(c/100).toFixed(2),iso=t=>new Date(t).toISOString();
 const notice=(topic,body,{key=secret,from=shop}={})=>{const raw=JSON.stringify(body);return new Request('https://hoc.example.test/api/merchant-paid',{method:'POST',headers:{'content-type':'application/json','x-shopify-topic':topic,'x-shopify-shop-domain':from,'x-shopify-hmac-sha256':createHmac('sha256',key).update(raw).digest('base64')},body:raw})};
 // A draft order with the food and the exact fee lines, already paid with the test gateway.
 function order(c,change={}){const id=++n,at=iso(now());
  const line=(title,cents,quantity=1)=>({id:++n,title,quantity,price:d(cents),gift_card:false,discount_allocations:[]}),gross=c.food_cents+c.discount_cents;
  const food={...line('Sample cookie box',gross),discount_allocations:c.discount_cents?[{amount:d(c.discount_cents)}]:[]};
  return {id,name:'#'+(1000+id%9000),test:true,financial_status:'paid',currency:'USD',presentment_currency:'USD',taxes_included:false,cancelled_at:null,processed_at:at,created_at:at,updated_at:at,
   total_price:d(c.total_cents),current_total_price:d(c.total_cents),total_tax:d(c.tax_cents),total_discounts:d(c.discount_cents),total_tip_received:'0.00',total_outstanding:'0.00',payment_gateway_names:['bogus'],source_name:'shopify_draft_order',
   line_items:[food,...checkoutLines(c).map(l=>line(l.title,l.cents))],shipping_lines:[],note_attributes:[],refunds:[],...change}}
 const payment=(o,change={})=>({id:++n,order_id:o.id,kind:'sale',status:'success',gateway:'bogus',amount:o.total_price,currency:'USD',test:o.test,created_at:iso(now()),processed_at:iso(now()),...change});
 // One food line carries the money, with its tax. Several lines are refunded at their own prices.
 const refund=(o,cents,lines,{tax=0,...change}={})=>({id:++n,order_id:o.id,created_at:iso(now()),processed_at:iso(now()),order_adjustments:[],refund_line_items:lines.map(l=>({line_item_id:l.id,quantity:1,subtotal:lines.length===1?d(cents-tax):l.price,total_tax:lines.length===1?d(tax):'0.00',line_item:{title:l.title}})),transactions:[{id:++n,kind:'refund',status:'success',gateway:'bogus',amount:d(cents),currency:'USD',test:o.test}],...change});
 return {order,payment,refund,paid:(o,x)=>notice('orders/paid',o,x),transaction:(o,change,x)=>notice('order_transactions/create',payment(o,change),x),
  cancelled:(o,x)=>notice('orders/cancelled',{...o,cancelled_at:iso(now()),updated_at:iso(now())},x),refunded:(o,cents,lines,change,x)=>notice('refunds/create',refund(o,cents,lines,change),x),notice};
}
