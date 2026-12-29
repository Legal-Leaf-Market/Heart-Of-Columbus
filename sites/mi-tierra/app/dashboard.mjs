import {createStaffSession} from './staff-session.mjs?v=delivery1';
import {renderPayment,paid} from './merchant-payment.mjs';
import {readDemo,writeDemo,slotLabel,money,DEMO_KEY,pickupSlots} from './pickup-core.mjs';
const $=s=>document.querySelector(s);let config=null,orderingLive=false,cateringLive=false,session=null,rows=[],inquiries=[],audioCtx=null,alerting=false,lastAlert=0,busy=false,signingIn=false,manualRenewing=false,manualFailureRenewedAt=undefined,seen=new Set(),driverOnline=false;
const demoOnly=location.pathname.startsWith('/preview/');
const CATERING_DEMO='mt-catering-demo-v1';
function readCateringDemo(){try{return JSON.parse(localStorage.getItem(CATERING_DEMO)||'[]').filter(x=>x.demo===true&&Date.now()-Date.parse(x.created_at)<86400000).slice(0,30)}catch{return[]}}
function writeCateringDemo(r){try{localStorage.setItem(CATERING_DEMO,JSON.stringify(r))}catch{}}
async function setup(){
 if(!demoOnly){const get=async path=>{try{const r=await fetch(path,{cache:'no-store'});return r.ok?await r.json():null}catch{return null}};const [p,c]=await Promise.all([get('/api/pickup'),get('/api/catering-config')]);orderingLive=p?.enabled===true;cateringLive=c?.enabled===true;config=orderingLive?p:cateringLive?c:null;}
 $('#mode').textContent=config?(orderingLive?'Staff access only. Online pickup is active.':'Staff access only. Food pickup remains disabled; catering inquiries are active.'):'DEMO MODE: all tickets and inquiries are samples on this browser only. No customer information or real orders are collected.';
 $('#catering-mode').textContent=cateringLive?'Live, private staff queue':'Demo inquiries only';
 $('#login').hidden=!config;$('#sample').hidden=!!config;$('#sample-catering').hidden=!!config;$('#sound').disabled=!!config;$('#refresh').disabled=!!config;
 if(config)session=createStaffSession({...config,onLock:lockTablet,initialRenewAfterMs:20_000});
 if(!config){$('#refresh').textContent='Refresh demo';await refresh();}
}
function chime(){if(!audioCtx||audioCtx.state!=='running')return;for(const [i,hz] of [740,980,740].entries()){let o=audioCtx.createOscillator(),g=audioCtx.createGain(),t=audioCtx.currentTime+i*.19;o.type='sine';o.frequency.value=hz;g.gain.setValueAtTime(.06,t);g.gain.exponentialRampToValueAtTime(.001,t+.16);o.connect(g);g.connect(audioCtx.destination);o.start(t);o.stop(t+.18)}}
$('#sound').onclick=async()=>{try{audioCtx??=new (window.AudioContext||window.webkitAudioContext)();await audioCtx.resume();alerting=true;$('#sound').textContent='Alerts enabled';$('#sound').disabled=true;chime();if(navigator.wakeLock)navigator.wakeLock.request('screen').catch(()=>{});}catch{$('#status').textContent='Sound unavailable. Keep the dashboard visible.'}};
function addText(parent,tag,t,cls){const e=document.createElement(tag);e.textContent=t;if(cls)e.className=cls;parent.append(e);return e}
function action(parent,label,fn,cls=''){const b=addText(parent,'button',label,cls);b.type='button';b.onclick=fn;return b}
let renderSignature='';
function deliveryControls(card,row){
 const d=row.mi_tierra_deliveries;if(!d)return false;
 const data=Array.isArray(d)?d[0]:d;if(!data)return false;
 const labels={new:'New delivery',accepted:'Accepted',ready:'Ready for dispatch',assigned:data.driver_accepted_attempt===data.attempt?'Accepted by driver · awaiting collection':'Offer sent to drivers',picked_up:'In driver custody',handed_off:'Delivered',failed:'Failed handoff — return required',returned:'Returned to counter',cancelled:'Cancelled'};
 addText(card,'p','Delivery · '+labels[data.status]+' · Attempt '+data.attempt,'small');
 addText(card,'p',data.address+', '+data.city+', IN '+data.zip);
 if(data.notes)addText(card,'p',data.notes);
 addText(card,'p','Driver '+money(data.driver_fee_cents)+' (gratuity included) · HOC '+money(data.hoc_fee_cents)+' · '+(data.distance_meters/1609.344).toFixed(2)+' mi');
 renderPayment(card,row,data,async args=>{if(!session?.active)throw Error('Sign in first.');await rpc('/rest/v1/rpc/hoc_payment_action',{method:'POST',body:JSON.stringify({p_id:row.id,...args})});await refresh()},message=>{$('#status').textContent=message});
 const actions=document.createElement('div');actions.className='actions';card.append(actions);
 const run=(ev,label,confirmText)=>action(actions,label,async()=>{const confirmed=confirmText?confirm(confirmText):false;if(confirmText&&!confirmed)return;try{await rpc('/rest/v1/rpc/mt_delivery_action',{method:'POST',body:JSON.stringify({p_id:row.id,p_event:ev,p_attempt:data.attempt,p_confirm:confirmed})});await refresh()}catch{if(session?.active)$('#status').textContent='Delivery action failed. Refresh and retry.'}});
 if(data.status==='new')run('accepted','Accept delivery');
 if(data.status==='accepted'&&paid(data))run('ready','Mark ready');
 if(data.status==='ready'){if(!paid(data))addText(actions,'span','Confirm payment before dispatch.','small');else if(driverOnline)run('assigned','Dispatch to drivers');else addText(actions,'span','No driver online — hold this order until available.','small');}
 if(data.status==='failed')run('returned','Confirm returned','Has the driver returned the food to the counter?');
 if(data.status==='returned'){if(!paid(data))addText(actions,'span','Confirm payment before redispatch.','small');else if(driverOnline)run('rescheduled','Redispatch to drivers');else addText(actions,'span','No driver online — wait to redispatch.','small');}
 if(['new','accepted','ready','assigned','returned'].includes(data.status))run('cancelled','Cancel delivery','Confirm the customer was informed and no order is in driver custody.');
 const events=addText(card,'details','');addText(events,'summary','Delivery attempt history');for(const x of data.events||[])addText(events,'p',x.event+' · '+new Date(x.at).toLocaleString()+(x.reason?' · '+x.reason:''),'small');
 return true;
}
function render(){
 const signature=JSON.stringify([rows,inquiries,driverOnline]);if(signature===renderSignature){notifyPending();return}renderSignature=signature;
 for(const [id,list] of [['pending',rows.filter(x=>x.status==='pending')],['accepted',rows.filter(x=>x.status==='accepted')],['done',rows.filter(x=>['completed','cancelled'].includes(x.status))]]) {
 const root=$('#'+id);root.replaceChildren();$('#'+id+'-count').textContent='('+list.length+')';if(!list.length)addText(root,'p','No tickets','empty');
 for(const row of list){const e=document.createElement('article');e.className='ticket '+id;root.append(e);
 addText(e,'h3','#'+row.order_number);addText(e,'p',row.customer_name||'Demo guest');addText(e,'p',slotLabel(Date.parse(row.pickup_time)));
 const ul=document.createElement('ul');e.append(ul);for(const l of row.order_items||[])addText(ul,'li',l.qty+' × '+l.name);
 addText(e,'p',row.onion?'Con cebolla y cilantro':'Sin cebolla ni cilantro');
 if(row.special_notes)addText(e,'p',row.special_notes);
 if(Number.isInteger(row.subtotal_cents))addText(e,'p','Subtotal '+money(row.subtotal_cents)+(row.mi_tierra_deliveries?' · Payment at merchant POS':' · Pay at counter'));
 if(row.customer_phone){const a=addText(e,'a','Call '+row.customer_phone);a.href='tel:'+row.customer_phone}
 if(deliveryControls(e,row))continue;
 const actions=document.createElement('div');actions.className='actions';e.append(actions);
 if(row.status==='pending')action(actions,'Accept / Aceptar',()=>change(row,'accepted'));
 if(row.status==='accepted')action(actions,'Picked up / Entregado',()=>change(row,'completed'));
 if(['pending','accepted'].includes(row.status))action(actions,'Cancel / Cancelar',()=>change(row,'cancelled'),'danger');
 if(id==='done')addText(actions,'span',row.status==='completed'?'Picked up':'Cancelled','small');
 }}
 const root=$('#catering-queue');root.replaceChildren();const active=inquiries.filter(x=>x.status!=='closed');$('#catering-count').textContent='('+active.length+' active)';
 if(!inquiries.length)addText(root,'p','No catering inquiries','empty');
 for(const q of inquiries){const card=document.createElement('article');card.className='ticket '+q.status;root.append(card);addText(card,'h3',q.service||'Wedding taco bar');addText(card,'p',q.customer_name||'Sample couple');addText(card,'p',(q.event_date||'Date TBD')+' · '+q.guests+' guests');if(q.venue)addText(card,'p',q.venue);if(q.notes)addText(card,'p',q.notes);if(q.crossroads)addText(card,'p','Interested in Crossroads DJ / MC');
 if(q.customer_email){const a=addText(card,'a',q.customer_email);a.href='mailto:'+encodeURIComponent(q.customer_email)}
 if(q.customer_phone){const a=addText(card,'a','Call '+q.customer_phone);a.href='tel:'+q.customer_phone}
 addText(card,'p',q.status==='new'?'New inquiry':q.status==='contacted'?'Contacted':'Closed','small');const buttons=document.createElement('div');buttons.className='actions';card.append(buttons);
 if(q.status==='new')action(buttons,'Mark contacted / Contactado',()=>changeCatering(q,'contacted'));
 if(q.status==='contacted')action(buttons,'Close inquiry / Cerrar',()=>changeCatering(q,'closed'));}
 notifyPending();
}
function notifyPending(){
 const pending=[...rows.filter(x=>x.status==='pending'),...inquiries.filter(x=>x.status==='new')];const unseen=pending.some(x=>!seen.has(x.id));seen=new Set(pending.map(x=>x.id));if(alerting&&pending.length&&(unseen||Date.now()-lastAlert>=30000)){chime();lastAlert=Date.now()}
}
function clearQueue(){driverOnline=false;$('#driver-presence').hidden=true;rows=[];inquiries=[];renderSignature='';render();}
function lockTablet(message='Signed out.'){
 alerting=false;manualRenewing=false;manualFailureRenewedAt=undefined;seen.clear();clearQueue();$('#session-status').hidden=true;$('#refresh').textContent='Renew session / Renovar sesión';$('#login').hidden=false;$('#signout').hidden=true;$('#refresh').disabled=true;$('#sound').disabled=true;$('#sound').textContent='Start order alerts';$('#status').textContent=message;
}
function showSessionStatus(){
 if(!config||!session?.active||manualRenewing)return;
 const status=$('#session-status');status.hidden=false;const renewed=session.lastRenewedAt;
 const message=manualFailureRenewedAt!==undefined&&renewed===manualFailureRenewedAt?'Renewal not confirmed. Try again / Inténtalo de nuevo.':renewed===null?'Signed in · Automatic session check scheduled.':'Session renewed successfully / Sesión renovada · '+new Date(renewed).toLocaleTimeString();
 if(status.textContent!==message)status.textContent=message;
}
function connectionLost(){
 clearQueue();if(session?.active){$('#session-status').hidden=false;$('#session-status').textContent='Connection interrupted / Conexión interrumpida';}$('#status').textContent='Connection interrupted. Reconnecting automatically… / Reconectando…';
}
async function rpc(path,options={}){return session.request(path,options)}
async function refresh(){if(busy)return;busy=true;const g=session?.generation;try{
 if(config){if(!session?.active||!$('#login').hidden)return;const [r,q,a]=await Promise.all([rpc('/rest/v1/mi_tierra_orders?select=*,mi_tierra_deliveries(*)&order=created_at.desc&limit=100'),cateringLive?rpc('/rest/v1/mi_tierra_catering?select=*&order=created_at.desc&limit=100'):[],rpc('/rest/v1/rpc/mt_driver_presence',{method:'POST',body:'{}'})]);if(g!==session.generation)return;rows=r;inquiries=q;driverOnline=a===true;$('#driver-presence').hidden=false;$('#driver-presence').textContent=driverOnline?'Driver available · Disponible':'No driver online · No disponible';}
 else {rows=readDemo();inquiries=readCateringDemo();}render();showSessionStatus();$('#status').textContent='Updated '+new Date().toLocaleTimeString();
 }catch{if(session?.active&&g===session.generation)connectionLost();}finally{busy=false}}
async function change(row,next){
 let staffName='';if(next==='cancelled'){if(config){staffName=prompt('Confirm you have informed the customer. Enter staff name:')?.trim()||'';if(staffName.length<2)return;}else if(!confirm('Cancel this demo ticket?'))return;}
 try{if(config)await rpc('/rest/v1/rpc/mt_update_status',{method:'POST',body:JSON.stringify({p_id:row.id,p_status:next,p_staff_name:staffName})});else writeDemo(readDemo().map(x=>x.id===row.id?{...x,status:next}:x));await refresh()}
 catch{if(!config||session?.active)$('#status').textContent='Could not update this ticket. Refresh and try again.'}
}
async function changeCatering(row,next){try{if(config){const result=await rpc('/rest/v1/rpc/mt_catering_status',{method:'POST',body:JSON.stringify({p_id:row.id,p_status:next})});if(result!==true)throw Error('Invalid state')}else writeCateringDemo(readCateringDemo().map(x=>x.id===row.id?{...x,status:next}:x));await refresh()}catch{if(!config||session?.active)$('#status').textContent='Could not update this inquiry. Refresh and try again.'}}
$('#login').addEventListener('submit',async e=>{e.preventDefault();if(signingIn||!session)return;signingIn=true;const submit=e.target.querySelector('button[type=submit]');submit.disabled=true;
 const f=new FormData(e.target),email=f.get('email'),password=f.get('password');e.target.reset();
 try{
 await session.signIn(email,password);e.target.hidden=true;showSessionStatus();$('#sound').disabled=false;$('#refresh').disabled=false;$('#signout').hidden=false;await refresh();
 }catch{lockTablet('Sign-in failed or account is not approved for Mi Tierra.')}finally{signingIn=false;submit.disabled=false}});
$('#signout').onclick=()=>{session?.signOut();lockTablet()};
$('#refresh').onclick=async()=>{
 if(!config){await refresh();return}
 if(!session?.active||manualRenewing)return;
 const generation=session.generation;manualRenewing=true;manualFailureRenewedAt=undefined;const button=$('#refresh'),status=$('#session-status');
 button.disabled=true;button.textContent='Renewing… / Renovando…';status.hidden=false;status.textContent='Renewing staff session…';
 try{await session.renew();if(session.generation!==generation)return;manualRenewing=false;showSessionStatus();await refresh();}
 catch{if(session.active&&session.generation===generation){manualFailureRenewedAt=session.lastRenewedAt;connectionLost();status.textContent='Renewal not confirmed. Try again / Inténtalo de nuevo.';}}
 finally{if(session.generation===generation){manualRenewing=false;button.disabled=!session.active;button.textContent='Renew session / Renovar sesión';}}
};
$('#sample').onclick=()=>{const id='DEMO-'+String(Date.now()).slice(-6);writeDemo([{id,order_number:id,created_at:new Date().toISOString(),pickup_time:new Date(pickupSlots()[0]).toISOString(),order_items:[{id:'asada',name:'Tacos de asada',qty:2},{id:'pastor',name:'Tacos al pastor',qty:1}],status:'pending',customer_name:'Demo guest',onion:true,demo:true},...readDemo()]);refresh()};
$('#sample-catering').onclick=()=>{const id='DEMO-CATERING-'+Date.now();writeCateringDemo([{id,service:'Wedding taco bar',customer_name:'Sample couple',guests:125,venue:'Columbus, Indiana',notes:'Ask about a live trompo and vegetarian options.',crossroads:true,status:'new',created_at:new Date().toISOString(),demo:true},...readCateringDemo()]);refresh()};
window.addEventListener('storage',e=>{if([DEMO_KEY,CATERING_DEMO].includes(e.key)&&!config)refresh()});window.addEventListener('online',refresh);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});setInterval(refresh,4000);await setup();

