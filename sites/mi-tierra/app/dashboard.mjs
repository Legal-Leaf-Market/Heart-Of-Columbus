import {readDemo,writeDemo,slotLabel,money,DEMO_KEY,pickupSlots} from './pickup-core.mjs';
const $=s=>document.querySelector(s);let config=null,token=null,rows=[],audioCtx=null,alerting=false,lastAlert=0,busy=false,seen=new Set();
const demoOnly=location.pathname.startsWith('/preview/');
async function setup(){if(!demoOnly)try{const res=await fetch('/api/pickup',{cache:'no-store'});if(res.ok){const x=await res.json();if(x.enabled===true)config=x}}catch{}
 $('#mode').textContent=config?'Staff access only. Orders are real once the restaurant activates pickup.':'DEMO MODE: all tickets are sample orders on this browser only. No customer information or real orders are collected.';
 $('#login').hidden=!config;$('#sample').hidden=!!config;$('#sound').disabled=!!config;$('#refresh').disabled=!!config;
 if(!config)await refresh();
}
function chime(){if(!audioCtx||audioCtx.state!=='running')return;for(const [i,hz] of [740,980,740].entries()){let o=audioCtx.createOscillator(),g=audioCtx.createGain(),t=audioCtx.currentTime+i*.19;o.type='sine';o.frequency.value=hz;g.gain.setValueAtTime(.06,t);g.gain.exponentialRampToValueAtTime(.001,t+.16);o.connect(g);g.connect(audioCtx.destination);o.start(t);o.stop(t+.18)}}
$('#sound').onclick=async()=>{try{audioCtx??=new (window.AudioContext||window.webkitAudioContext)();await audioCtx.resume();alerting=true;$('#sound').textContent='Alerts enabled';$('#sound').disabled=true;chime();if(navigator.wakeLock)navigator.wakeLock.request('screen').catch(()=>{});}catch{$('#status').textContent='Sound unavailable. Keep the dashboard visible.'}};
function addText(parent,tag,t,cls){const e=document.createElement(tag);e.textContent=t;if(cls)e.className=cls;parent.append(e);return e}
function action(parent,label,fn,cls=''){const b=addText(parent,'button',label,cls);b.type='button';b.onclick=fn;return b}
function render(){
 for(const [id,list] of [['pending',rows.filter(x=>x.status==='pending')],['accepted',rows.filter(x=>x.status==='accepted')],['done',rows.filter(x=>['completed','cancelled'].includes(x.status))]]) {
 const root=$('#'+id);root.replaceChildren();$('#'+id+'-count').textContent='('+list.length+')';if(!list.length)addText(root,'p','No tickets','empty');
 for(const row of list){const e=document.createElement('article');e.className='ticket '+id;root.append(e);
 addText(e,'h3','#'+row.order_number);addText(e,'p',row.customer_name||'Demo guest');addText(e,'p',slotLabel(Date.parse(row.pickup_time)));
 const ul=document.createElement('ul');e.append(ul);for(const l of row.order_items||[])addText(ul,'li',l.qty+' × '+l.name);
 addText(e,'p',row.onion?'Con cebolla y cilantro':'Sin cebolla ni cilantro');
 if(row.special_notes)addText(e,'p',row.special_notes);
 if(Number.isInteger(row.subtotal_cents))addText(e,'p','Subtotal '+money(row.subtotal_cents)+' · Pay at counter');
 if(row.customer_phone){const a=addText(e,'a','Call '+row.customer_phone);a.href='tel:'+row.customer_phone}
 const actions=document.createElement('div');actions.className='actions';e.append(actions);
 if(row.status==='pending')action(actions,'Accept / Aceptar',()=>change(row,'accepted'));
 if(row.status==='accepted')action(actions,'Picked up / Entregado',()=>change(row,'completed'));
 if(['pending','accepted'].includes(row.status))action(actions,'Cancel / Cancelar',()=>change(row,'cancelled'),'danger');
 if(id==='done')addText(actions,'span',row.status==='completed'?'Picked up':'Cancelled','small');
 }}
 const pending=rows.filter(x=>x.status==='pending');const unseen=pending.some(x=>!seen.has(x.id));seen=new Set(pending.map(x=>x.id));if(alerting&&pending.length&&(unseen||Date.now()-lastAlert>=30000)){chime();lastAlert=Date.now()}
}
async function rpc(path,options={}){const r=await fetch(config.supabaseUrl+path,{...options,headers:{apikey:config.anonKey,authorization:'Bearer '+token,'content-type':'application/json',...(options.headers||{})},cache:'no-store'});if(!r.ok)throw Error('Staff session unavailable.');return r.json()}
async function refresh(){if(busy)return;busy=true;try{
 if(config){if(!token)return;rows=await rpc('/rest/v1/mi_tierra_orders?select=*&order=created_at.desc&limit=100');}
 else rows=readDemo();render();$('#status').textContent='Updated '+new Date().toLocaleTimeString();
 }catch{$('#status').textContent='Unable to refresh. Check your connection or sign in again.'}finally{busy=false}}
async function change(row,next){
 let staffName='';if(next==='cancelled'){if(config){staffName=prompt('Confirm you have informed the customer. Enter staff name:')?.trim()||'';if(staffName.length<2)return;}else if(!confirm('Cancel this demo ticket?'))return;}
 try{if(config)await rpc('/rest/v1/rpc/mt_update_status',{method:'POST',body:JSON.stringify({p_id:row.id,p_status:next,p_staff_name:staffName})});else writeDemo(readDemo().map(x=>x.id===row.id?{...x,status:next}:x));await refresh()}
 catch{$('#status').textContent='Could not update this ticket. Refresh and try again.'}
}
$('#login').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target);try{
 const r=await fetch(config.supabaseUrl+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:config.anonKey,'content-type':'application/json'},body:JSON.stringify({email:f.get('email'),password:f.get('password')})});
 if(!r.ok)throw Error('Sign-in failed');const x=await r.json();token=x.access_token;
 const allowed=await rpc('/rest/v1/rpc/mt_is_staff',{method:'POST',body:'{}'});if(allowed!==true)throw Error('Not staff');
 e.target.reset();e.target.hidden=true;$('#sound').disabled=false;$('#refresh').disabled=false;$('#signout').hidden=false;await refresh();
 }catch{token=null;$('#status').textContent='Sign-in failed or account is not approved for Mi Tierra.'}});
$('#signout').onclick=()=>{token=null;rows=[];render();$('#login').hidden=false;$('#signout').hidden=true;$('#refresh').disabled=true;$('#sound').disabled=true;alerting=false};
$('#refresh').onclick=refresh;
$('#sample').onclick=()=>{const id='DEMO-'+String(Date.now()).slice(-6);writeDemo([{id,order_number:id,created_at:new Date().toISOString(),pickup_time:new Date(pickupSlots()[0]).toISOString(),order_items:[{id:'asada',name:'Tacos de asada',qty:2},{id:'pastor',name:'Tacos al pastor',qty:1}],status:'pending',customer_name:'Demo guest',onion:true,demo:true},...readDemo()]);refresh()};
window.addEventListener('storage',e=>{if(e.key===DEMO_KEY&&!config)refresh()});setInterval(refresh,4000);await setup();
