import {createStaffSession} from './staff-session.mjs';
import {summarizeNetwork,centsFromInput,columbusToday,reconcileDriverSource,checkShopAccount} from './network-operations-core.mjs';
const $=s=>document.querySelector(s),status=$('#status'),period=$('#period'),cost=$('#cost'),shop=$('#shop'),payment=$('#shop-payment'),today=columbusToday();
const usd=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
const make=(parent,tag,value,cls)=>{const e=document.createElement(tag);e.textContent=value;if(cls)e.className=cls;parent.append(e);return e};
let session=null,busy=false,pending=null,reportReady=false,earningsSource=null,account=null,paying=null;
period.elements.start.value=today.slice(0,8)+'01';period.elements.end.value=today;cost.elements.day.value=today;payment.elements.received.value=today;
for(const field of [period.elements.start,period.elements.end,cost.elements.day,payment.elements.received])field.max=today;
function clearShop(){account=null;$('#shop-account').replaceChildren();payment.hidden=true}
function clearReport(){clearShop();reportReady=false;earningsSource=null;$('#driver-earnings').replaceChildren();$('#recovery-queue').replaceChildren();$('#export-earnings').disabled=true;$('#report').hidden=true;$('#totals').replaceChildren();$('#merchants').replaceChildren();$('#costs').replaceChildren();}
function lock(message){clearReport();pending=paying=null;shop.replaceChildren(new Option('Choose a shop',''));payment.reset();payment.elements.received.value=today;$('#cost-merchant').replaceChildren(new Option('Shared network',''));cost.reset();cost.elements.day.value=today;$('#workspace').hidden=true;$('#login').hidden=false;status.textContent=message;}
function rpc(name,args){return session.request('/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(args)})}
function render(raw,source){
 const {merchants,totals:t}=summarizeNetwork(raw),metrics=$('#totals'),cards=$('#merchants'),costs=$('#costs'),select=$('#cost-merchant');
 metrics.replaceChildren();cards.replaceChildren();costs.replaceChildren();
 for(const [label,value] of [['Completed deliveries',String(t.orders)],['Active deliveries',String(t.active_orders)],['Owed to drivers, tips included',usd(t.driver_cents+t.tip_cents)],['Tips in that total',usd(t.tip_cents)],['HOC earned fees',usd(t.hoc_cents)],['Refunds HOC covered',usd(t.refund_cost_cents)],['Direct HOC costs',usd(t.direct_cost_cents)],['Shared HOC costs',usd(t.shared_cost_cents)],...(t.unclassified_cost_cents?[['Costs not marked real or test',usd(t.unclassified_cost_cents)]]:[]),['Network contribution',t.contribution_cents===null?'Unknown':usd(t.contribution_cents)]]){
  const card=make(metrics,'article','','metric');make(card,'span',label);make(card,'strong',value);
 }
 const selected=select.value;select.replaceChildren(new Option('Shared network',''));
 const names=new Map(),chosen=shop.value;shop.replaceChildren(new Option('Choose a shop',''));
 for(const m of merchants){
  names.set(m.merchant_id,m.name);select.append(new Option(m.name,m.merchant_id));shop.append(new Option(m.name,m.merchant_id));
  const article=make(cards,'article','','network-card');make(article,'h3',m.name);
  make(article,'p',m.merchant_id==='mi-tierra'?'Legacy storefront':m.intake_enabled?'Merchant intake flag on':'Intake disabled');
  const dl=make(article,'dl','');
  for(const [label,value] of [['Pickup configured',m.pickup_configured?'Yes':'Missing'],['Verified staff',m.verified_staff===null?'Legacy access':String(m.verified_staff)],['Active deliveries',m.active_orders],['Completed deliveries',m.orders],...(m.test_orders?[['Test deliveries, not counted',m.test_orders]]:[]),['Driver fees',usd(m.driver_cents)],['Driver tips',usd(m.tip_cents)],['HOC earned fees',usd(m.hoc_cents)],...(m.refund_cost_cents?[['Refunds HOC covered',usd(m.refund_cost_cents)]]:[]),['Shop owes now, driver pay included',usd(m.owes_now_cents??0)],...(m.off_ledger_orders?[['Deliveries not in the ledger',m.off_ledger_orders]]:[]),['Direct costs',usd(m.cost_cents)],...(m.unclassified_cost_cents?[['Costs not marked',usd(m.unclassified_cost_cents)]]:[]),['Contribution before shared costs',m.contribution_cents===null?'Unknown':usd(m.contribution_cents)]]){
   make(dl,'dt',label);make(dl,'dd',String(value));
  }
  const link=make(article,'a','Open merchant tablet');link.href=m.merchant_id==='mi-tierra'?'dashboard.html':'merchant-tablet.html?merchant='+encodeURIComponent(m.merchant_id);
 }
 if([...select.options].some(o=>o.value===selected))select.value=selected;
 if([...shop.options].some(o=>o.value===chosen))shop.value=chosen;
 if(!raw.costs.length)make(costs,'p','No recorded HOC costs in this period.');
 for(const row of raw.costs){
  const line=make(costs,'div','','cost-row');make(line,'span',[row.day,names.get(row.merchant_id)||'Shared network',row.category,usd(row.cents),{real:'Real',test:'Test, not counted'}[row.mode]??'Not marked. Void it and enter it again.'].join(' · '));
  const button=make(line,'button','Void','secondary');button.type='button';button.onclick=()=>voidCost(row.id);
 }
 const drivers=$('#driver-earnings');drivers.replaceChildren();
 for(const d of source.drivers){
  const card=make(drivers,'div','','cost-row');make(card,'span',(d.display_name||'Driver '+d.driver_id.slice(0,8))+' · '+d.orders+' deliveries · '+usd(d.fee_cents)+' fees + '+usd(d.tip_cents)+' tips');make(card,'strong',usd(d.earned_cents));
 }
 if(!source.drivers.length)make(drivers,'p','No completed driver earnings in this period.');
 earningsSource=source;$('#export-earnings').disabled=false;
 reportReady=true;$('#report').hidden=false;
}
function renderRecovery(rows){
 if(!Array.isArray(rows))throw Error('Recovery queue unavailable.');
 const queue=$('#recovery-queue');queue.replaceChildren();
 if(!rows.length){make(queue,'p','No claimed deliveries requiring review.');return}
 for(const row of rows){
  if(!row.order_id||!row.driver_id||!Number.isInteger(row.attempt)||!['assigned','picked_up','failed'].includes(row.status))throw Error('Invalid recovery record.');
  const card=make(queue,'article','','network-card');
  make(card,'h3',row.merchant_name+' · Order #'+row.order_number);
  make(card,'p',(row.driver_name||'Driver '+row.driver_id.slice(0,8))+' · '+row.status.replaceAll('_',' ')+' · '+(row.driver_authorized?'Authorized':'Access revoked'));
  const label=make(card,'label','Recovery reason');
  const reason=make(label,'select','');reason.append(new Option('Choose reason',''),new Option('Driver unavailable','driver_unavailable'),new Option('Driver access revoked','driver_revoked'),new Option('Operator verified return','operator_verified_return'));reason.required=true;
  const action=row.status==='assigned'?'Release at counter':'Confirm physical return';
  const button=make(card,'button',action,'secondary');button.type='button';button.disabled=true;reason.onchange=()=>{button.disabled=!reason.value};
  button.onclick=()=>{
   if(!reportReady||busy||!reason.value||!session?.active)return;
   const confirmation=row.status==='assigned'?'I verified with the merchant that this order has never left the counter. Release the old claim?':'I verified with the merchant that this order has physically returned to the counter. Release the old custody?';
   if(!confirm(confirmation+' This does not mark it delivered or pay a driver.'))return;
   void run(async()=>{
    const result=await rpc('hoc_recover_to_counter',{p_id:row.order_id,p_attempt:row.attempt,p_driver:row.driver_id,p_status:row.status,p_reason:reason.value,p_confirm:true});
    if(result?.status!==(row.status==='assigned'?'ready':'returned')||result?.attempt!==row.attempt)throw Error('Recovery result not confirmed.');
    await refresh();
   });
  };
 }
}
async function loadShop(){
 clearShop();const merchant=shop.value;if(!merchant)return;
 const data=checkShopAccount(await rpc('hoc_shop_account',{p_merchant:merchant}),merchant);
 if(!session.active||shop.value!==merchant)return;
 account=data;const box=$('#shop-account'),big=make(box,'p',data.name+' owes ','shop-owes');make(big,'strong',usd(data.owes_now_cents));
 make(box,'p',usd(data.delivered_cents)+' for completed deliveries, less '+usd(data.paid_cents)+' paid.','report-note');
 if(data.not_in_ledger)make(box,'p',data.not_in_ledger+' older deliveries were never posted and are not in this amount. Settle those by hand.','report-note');
 const list=(title,rows,empty,line)=>{make(box,'h3',title);if(!rows.length)make(box,'p',empty,'report-note');for(const row of rows)line(make(box,'div','','cost-row'),row)};
 list('By week, starting Monday',data.weeks,'No completed deliveries yet.',(el,w)=>{make(el,'span',w.week+' · '+w.deliveries+' deliveries');make(el,'strong',usd(w.owed_cents))});
 list('Deliveries, last 5 weeks',data.deliveries,'None.',(el,d)=>{make(el,'span',[d.day,d.shop_reference?'Shop order '+d.shop_reference:d.order_number?'Order #'+d.order_number:'Order '+d.order_id.slice(0,8),'driver '+usd(d.driver_fee_cents)+(d.tip_cents?' + '+usd(d.tip_cents)+' tip':''),'HOC '+usd(d.hoc_fee_cents)].join(' · '));make(el,'strong',usd(d.owed_cents))});
 list('Payments recorded',data.payments,'None yet.',(el,p)=>{make(el,'span',[p.received_on,p.reference,p.voided?'Voided, not counted':null].filter(Boolean).join(' · '));make(el,'strong',usd(p.cents));
  if(p.can_void&&!p.voided){const b=make(el,'button','Void payment','secondary');b.type='button';b.onclick=()=>voidPayment(p)}});
 payment.hidden=data.owes_now_cents===0;
}
async function refresh(){
 const start=period.elements.start.value,end=period.elements.end.value;
 const merchantSelection=cost.elements.merchant.value;
 clearReport();if(!start||!end||start>end||end>today)throw Error('Choose a valid reporting period.');
 const args={p_start:start,p_end:end};
 const [raw,source,recovery]=await Promise.all([rpc('hoc_network_report',args),rpc('hoc_driver_earnings_source',args),rpc('hoc_recovery_queue',{})]);
 if(!session.active||start!==period.elements.start.value||end!==period.elements.end.value)throw Error('Reporting period changed.');
 render(raw,reconcileDriverSource(raw,source));
 renderRecovery(recovery);
 if([...cost.elements.merchant.options].some(o=>o.value===merchantSelection))cost.elements.merchant.value=merchantSelection;
 await loadShop();
 status.textContent='Updated '+new Date().toLocaleTimeString();
}
async function run(work){
 if(busy||!session?.active)return;busy=true;
 try{await work()}catch(e){if(session.active){clearReport();status.textContent=e.message+' Refresh the report before continuing.'}}finally{busy=false}
}
$('#export-earnings').onclick=()=>{
 if(!session?.active||!reportReady||!earningsSource)return;
 const data={...earningsSource,periodStart:period.elements.start.value,periodEnd:period.elements.end.value};
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download='hoc-books-source-'+data.periodEnd+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
period.onsubmit=e=>{e.preventDefault();void run(refresh)};
period.oninput=()=>{clearReport();status.textContent='Refresh for the selected period.'};
cost.onsubmit=e=>{e.preventDefault();if(!reportReady)return;void run(async()=>{
 const f=Object.fromEntries(new FormData(cost)),data={p_merchant:f.merchant||null,p_day:f.day,p_category:f.category,p_cents:centsFromInput(f.amount),p_mode:f.mode};
 if(!['real','test'].includes(data.p_mode))throw Error('Choose real or test for this cost.');
 if(data.p_day<period.elements.start.value||data.p_day>period.elements.end.value)throw Error('Choose a cost date within the displayed reporting period.');
 const key=JSON.stringify(data);if(!pending||pending.key!==key)pending={key,id:crypto.randomUUID()};
 if(await rpc('hoc_network_add_cost',{p_id:pending.id,...data})!==true)throw Error('Cost was not confirmed.');
 // Keep the retry ID if the write result is uncertain. Clear only on confirmed success.
 pending=null;cost.elements.amount.value='';await refresh();
})};
shop.onchange=()=>{payment.elements.amount.value='';payment.elements.reference.value='';paying=null;clearShop();if(busy)return void(shop.value='');void run(loadShop)};
payment.onsubmit=e=>{e.preventDefault();if(!reportReady||busy||!account)return;
 const f=Object.fromEntries(new FormData(payment)),say=text=>{status.textContent=text};let cents;
 try{cents=centsFromInput(f.amount)}catch(error){return say(error.message)}
 if(cents>account.owes_now_cents)return say(account.name+' owes '+usd(account.owes_now_cents)+'. Nothing was recorded.');
 const data={p_merchant:account.merchant,p_cents:cents,p_reference:f.reference.trim(),p_received:f.received};
 if(!confirm('Record that '+account.name+' paid '+usd(cents)+' ('+data.p_reference+')? This does not charge anyone.'))return;
 void run(async()=>{
  // The same entry keeps its ID until it is confirmed, so a lost answer never records it twice.
  const key=JSON.stringify(data);if(paying?.key!==key)paying={key,id:crypto.randomUUID()};
  const done=await rpc('hoc_shop_payment_record',{p_id:paying.id,...data});if(done?.merchant!==data.p_merchant)throw Error('Payment was not confirmed.');
  paying=null;payment.elements.amount.value='';payment.elements.reference.value='';await refresh();
 })};
async function voidPayment(p){const merchant=account?.merchant;if(!merchant||busy||!confirm('Void the '+usd(p.cents)+' payment ('+p.reference+')? The shop will owe it again. The entry stays in the history.'))return;await run(async()=>{await rpc('hoc_shop_payment_void',{p_id:p.id,p_merchant:merchant});await refresh()})}
async function voidCost(id){if(!reportReady||busy||!confirm('Void this cost entry? It will remain in the audit history.'))return;await run(async()=>{await rpc('hoc_network_void_cost',{p_id:id});await refresh()})}
$('#login').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;const f=new FormData(e.target);e.target.reset();try{await session.signIn(f.get('email'),f.get('password'));$('#login').hidden=true;$('#workspace').hidden=false;await refresh()}catch{if(session?.active){clearReport();status.textContent='Report unavailable. Refresh or sign out.'}else lock('Sign-in failed or operator access is not approved.')}finally{busy=false}};
$('#signout').onclick=()=>{session.signOut();lock('Signed out.')};
try{const cfg=await(await fetch('/api/driver-config',{cache:'no-store'})).json();if(!cfg.enabled)throw Error();session=createStaffSession({...cfg,role:'network-operator',onLock:lock});$('#login').hidden=false;status.textContent='Sign in with an approved HOC network operator account.'}catch{status.textContent='Network operations unavailable.'}
// Recheck permissions and refresh data periodically; never retain a stale financial report when disconnected.
setInterval(()=>{if(session?.active&&!busy&&reportReady&&!cost.elements.amount.value&&!payment.elements.amount.value&&!payment.elements.reference.value)void run(refresh)},60000);
