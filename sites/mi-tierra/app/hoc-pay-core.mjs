// Pure display rules for the HOC Pay page. The server and database decide what is allowed.
export const money=c=>(c/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
export function lines(o){
 const rows=[['Items from '+o.merchant,o.food_cents],['Sales tax',o.tax_cents],['Driver fee',o.driver_fee_cents],['Heart of Columbus fee',o.hoc_fee_cents],...(o.tip_cents?[['Tip, all to your driver',o.tip_cents]]:[])];
 if(!rows.every(([,c])=>Number.isSafeInteger(c)&&c>=0)||rows.reduce((n,[,c])=>n+c,0)!==o.total_cents)throw Error('Order amounts do not add up');
 return rows;
}
const HOLDS={refund_due:'Paid, but the order cannot continue. A refund is due.',partial_refund:'Part of this payment was refunded.',refunded:'This payment was refunded.',dispute:'This payment is disputed and on hold.'};
export function orderView(o){
 if(o.attempt_state==='succeeded')return {step:'done',text:o.hold?HOLDS[o.hold]||'This payment is on hold.':'Paid in test mode.'};
 if(o.attempt_state==='review')return {step:'wait',text:'An earlier payment is being checked. Please do not pay another way yet.'};
 if(o.attempt_state)return {step:'unfinished',text:'A payment was started but is not finished.'};
 if(o.payment_status==='confirmed')return {step:'done',text:'Paid directly to '+o.merchant+'.'};
 if(!['new','accepted','ready'].includes(o.delivery_status))return {step:'done',text:'This order is closed.'};
 return {step:'pay',text:'Waiting for payment.'};
}
export const cardUsable=(c,now=new Date())=>c.exp_year>now.getFullYear()||(c.exp_year===now.getFullYear()&&c.exp_month>=now.getMonth()+1);
export const RESULTS={paid:'Test payment confirmed. No real money moved.',processing:'The payment is still processing. Check again in a moment.',declined:'The card was declined or not verified. Nothing was charged. You can try again.',canceled:'The payment was canceled. Nothing was charged.',unfinished:'The payment is not finished. Continue or cancel it.',review:'An earlier payment is being checked. Please do not pay another way yet.',held:'The payment went through, but the order is on hold. Heart of Columbus will review it.',none:'No payment was started.'};
export function phone(value){const d=String(value??'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');return /^[2-9]\d{2}[2-9]\d{6}$/.test(d)?'+1'+d:null}
