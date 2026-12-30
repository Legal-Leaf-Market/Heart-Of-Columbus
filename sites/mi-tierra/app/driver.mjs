// HOC Driver: the authenticated driver app. Every order, dollar and mile comes from the
// driver RPCs; the database decides what is allowed and this page only asks.
import {createStaffSession} from './staff-session.mjs';
import {FAILURE_REASONS} from './delivery-core.mjs';
import {money as usd,slotLabel} from './pickup-core.mjs';
import {payWithTip,columbusDate,mileageTotals,odometerTenths,moveStop,driverPnl,reportStart,EXPENSE_CATEGORIES} from './driver-ops-core.mjs';
import {PICKUP_ADDRESS,deliveryAddress,navigationUrl,tripStage,tripNavigation,samplePosition,newGpsState,pauseGps,gpsTenths} from './driver-trip-core.mjs';
import {createGpsSource} from './driver-gps-source.mjs';
import {createVault} from './driver-vault.mjs';
import {$,h,line,toast,ask,closeSheets,downloadCsv} from './driver-ui.mjs';

const APP_VERSION='2.0.0',POLL_MS=4000,HEARTBEAT_MS=45_000,REMIND_MS=20_000,WAIT='…';
const native=navigator.userAgent.match(/HOCDriverAndroid\/([\w.-]+)/)?.[1]??null;
const nativeGps=typeof window.HOCNativeLocation?.postMessage==='function';
// Newer Android versions keep measuring while another app is on screen or the phone is locked.
const backgroundGps=nativeGps&&/ BackgroundGPS\b/.test(navigator.userAgent);
const gpsSource=createGpsSource({native:nativeGps,bridge:window.HOCNativeLocation,geolocation:navigator.geolocation});
const vault=createVault(window.HOCNativeVault);
const money=cents=>cents===null||cents===undefined?'N/A':usd(cents||0);
const less=cents=>cents===null?'N/A':money(-cents);
const clock=ms=>new Date(ms).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const dayName=(day,options={weekday:'short',month:'short',day:'numeric'})=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',...options}).format(new Date(day+'T12:00:00Z'));
const addDays=(day,n)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};

let session=null,polling=false,pollAgain=false,saving=false,epoch=0,signingIn=false;
let connected=false,unreachable=false,lastUpdate=null,heartbeatAt=0,dropped=false;
let jobs=[],ops=null,pnl=null,dayPnl=null,todayPnl=null,loaded=null;
let day=columbusDate(),period='day',maxDay=day;
let drawn={},navigated=new Set(),openCards=new Set();

/* ---------- Session ---------- */
let remember=false,canRemember=false,kept=false; // Android app only: keep an encrypted sign-in behind the phone's own lock.
function forget(){remember=false;vault?.clear();drawUnlock(false)}
function drawUnlock(saved){
 $('#unlock').hidden=!saved;$('#remember-row').hidden=!canRemember;$('#unlock-row').hidden=!vault;
 $('#login-lede').textContent=saved?'Unlock with your face, fingerprint or phone PIN.':'Sign in with your approved driver account.';
 $('#login').classList.toggle('second',saved);$('#login-submit').classList.toggle('primary',!saved);
 $('#unlock-toggle').textContent=remember?'Turn off':'Turn on';$('#unlock-toggle').setAttribute('aria-pressed',String(remember));$('#unlock-toggle').disabled=!canRemember;
 $('#unlock-copy').textContent=!canRemember?'Set up a screen lock on this phone to use this.':remember?'On. Your sign-in is kept encrypted on this phone. Your password is not.':'Off. You need your password each time the app starts.';
}
async function checkVault(){
 if(!vault)return false;
 const state=await vault.status();canRemember=state!=='unavailable';drawUnlock(state==='saved');return state==='saved';
}
function reset(message=''){
 // An expired sign-in must not throw away a drive in progress. Signing out does.
 const keepMiles=!!message&&(gpsWatch!==null||!!gpsReview);
 closeSheets();if(!keepMiles)resetGps();navigated.clear();openCards.clear();drawn={};epoch++;
 jobs=[];ops=pnl=dayPnl=todayPnl=loaded=lastUpdate=null;connected=unreachable=dropped=false;heartbeatAt=0;pendingMileage=pendingExpense=null;
 for(const id of ['#jobs','#route-list','#mileage-list','#expense-list','#sum','#pnl-cash','#pnl-miles','#pnl-merchants'])$(id).replaceChildren();
 $('#route').hidden=true;$('#route-map').removeAttribute('href');$('#mileage-form').reset();
 setAlerts(false);tab('drive');toast('');
 document.body.classList.remove('signed-in');
 for(const id of ['#workspace','#tabs','#open-settings','#banner'])$(id).hidden=true;
 $('#login-view').hidden=false;$('#login-error').textContent=message+(keepMiles?' Your GPS miles are safe. Sign in to review them.':'');$('#password').value='';
}
async function boot(){
 try{
  const response=await fetch('/api/driver-config',{cache:'no-store'});
  if(!response.ok)throw Error();
  const config=await response.json();
  if(!config.enabled){$('#boot').textContent='Driver sign-in is not available right now.';return}
  session=createStaffSession({...config,role:'driver',initialRenewAfterMs:20_000,onLock:()=>{forget();reset('Your session ended. Sign in again.')},onRefreshToken:token=>{if(remember){vault.save(token);kept=true}}});
  const saved=await checkVault();$('#boot').hidden=true;$('#login-view').hidden=false;if(saved)unlock();
 }catch{$('#boot').textContent='No connection. Trying again.';setTimeout(boot,5000)}
}
async function enter(){
 $('#password').value='';$('#login-error').textContent='';$('#login-view').hidden=true;document.body.classList.add('signed-in');
 for(const id of ['#workspace','#tabs','#open-settings'])$(id).hidden=false;
 drawUnlock(false);window.scrollTo(0,0);drawAll();$('#shift-title').focus();await poll();
}
const isOffline=error=>!navigator.onLine||error instanceof TypeError||error?.name==='TimeoutError';
async function unlock(){
 if(signingIn||!session||session.active)return;
 signingIn=true;const button=$('#unlock');button.disabled=true;$('#login-error').textContent='';
 try{
  const token=await vault.open();if(!token){if(!await checkVault())$('#login-error').textContent='Your saved sign-in could not be opened. Sign in with your password.';return}
  button.textContent='Opening';remember=true;await session.resume(token);await enter();
 }catch(error){
  // A rejected sign-in was already cleared. Anything else can simply be tried again.
  if(remember){remember=false;$('#login-error').textContent=isOffline(error)?'No connection. Check your internet, then unlock again.':'Could not open your shift right now. Try again in a moment.'}
 }finally{signingIn=false;button.disabled=false;button.textContent='Unlock'}
}
$('#unlock').onclick=unlock;
$('#unlock-toggle').onclick=async event=>{
 if(!session?.active)return;
 if(remember){forget();toast('Face and fingerprint unlock is off.');return}
 event.target.disabled=true;remember=true;kept=false;
 try{await session.renew();if(!kept)await session.renew();toast('Face and fingerprint unlock is on.')}catch{if(session.active){remember=false;toast('Could not turn that on. Check your connection.',true)}}
 finally{if(session.active)drawUnlock(false)}
};
$('#login').onsubmit=async event=>{
 event.preventDefault();if(signingIn||!session)return;
 signingIn=true;const button=$('#login-submit'),form=new FormData(event.target);
 button.disabled=true;button.textContent='Signing in';$('#login-error').textContent='';
 try{
  remember=canRemember&&$('#remember').checked;
  await session.signIn(form.get('email').trim(),form.get('password'));
  if(vault&&!remember)forget();
  await enter();
 }catch(error){
  remember=false;
  $('#login-error').textContent=isOffline(error)?'Could not reach sign-in. Check your connection and try again.':'Sign-in failed. Check your password, and that this is the approved driver account.';
  $('#password').value='';$('#password').focus();
 }finally{signingIn=false;button.disabled=false;button.textContent='Sign in'}
};
$('#show-password').onclick=event=>{const input=$('#password'),show=input.type==='password';input.type=show?'text':'password';event.target.textContent=show?'Hide':'Show';event.target.setAttribute('aria-pressed',String(show))};
$('#signout').onclick=async()=>{
 $('#settings').close();
 const unsaved=gpsWatch!==null||gpsReview,active=jobs.some(row=>row.delivery.driver_accepted);
 const body=[unsaved?'Your unsaved GPS miles will be lost.':'',active?'Your accepted orders stay assigned to you.':'','You will go offline and stop receiving orders.',remember?'You will need your password next time. To keep quick unlock, go offline and close the app instead.':''].filter(Boolean).join(' ');
 if(!await ask({title:'Sign out?',body,ok:'Sign out',cancel:'Stay'})||!session?.active)return;
 try{await rpc('mt_driver_set_available',{p_available:false})}catch{}finally{session.signOut();forget();reset()}
};

/* ---------- Server ---------- */
const rpc=(name,args={})=>session.request('/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(args)});
const minDay=()=>addDays(maxDay,-90);
const periodStart=()=>[minDay(),reportStart(day,period)].sort().at(-1);
function rollover(){const today=columbusDate();if(today!==maxDay){const follow=day===maxDay;maxDay=today;if(follow)day=today}}

async function poll(){
 if(!session?.active||saving)return;
 if(polling){pollAgain=true;return}
 polling=true;rollover();
 const mark=epoch,generation=session.generation,want={day,period},start=periodStart(),today=maxDay;
 const current=()=>session.generation===generation&&epoch===mark;
 try{
  if(ops?.available&&Date.now()-heartbeatAt>HEARTBEAT_MS){await rpc('mt_driver_heartbeat');heartbeatAt=Date.now()}
  const [rows,operations,dayReport,periodReport,todayReport]=await Promise.all([
   rpc('mt_driver_jobs'),rpc('mt_driver_operations',{p_day:day}),rpc('mt_driver_pnl',{p_start:day,p_end:day}),
   period==='day'?null:rpc('mt_driver_pnl',{p_start:start,p_end:day}),
   today===day?null:rpc('mt_driver_pnl',{p_start:today,p_end:today})]);
  if(!current()){pollAgain=true;return}
  if(ops?.available&&!operations.available)dropped=true;
  if(operations.available)dropped=false;
  jobs=rows;ops=operations;dayPnl=dayReport;pnl=periodReport??dayReport;todayPnl=todayReport??dayReport;loaded=want;
  connected=true;unreachable=false;lastUpdate=Date.now();announce();drawAll();
 }catch{
  if(session.active&&current()){connected=false;unreachable=true;drawAll()}
 }finally{polling=false;if(pollAgain){pollAgain=false;poll()}}
}
async function run(name,args,done,failed='That did not save. Check your connection and try again.'){
 if(saving||!session?.active)return false;
 if(!connected){toast('No connection. Nothing was changed.',true);return false}
 saving=true;epoch++;syncLocks();const generation=session.generation;let ok=false;
 try{await rpc(name,args);if(generation===session.generation){ok=true;toast(done)}}
 catch{if(session.active&&generation===session.generation)toast(failed,true)}
 finally{saving=false;if(session.active&&generation===session.generation){syncLocks();await poll()}}
 return ok;
}
function syncLocks(){for(const node of document.querySelectorAll('[data-live]'))node.disabled=saving||!connected||node.dataset.off==='1';$('#main').setAttribute('aria-busy',String(saving))}
// Redraw a region only when its data changed, so taps and focus survive the poll.
function changed(key,value){const next=JSON.stringify(value);if(drawn[key]===next)return false;drawn[key]=next;return true}
function drawAll(){drawConnection();drawShift();drawJobs();drawRoute();drawEarnings();drawMileage();syncLocks()}

/* ---------- Drive ---------- */
function drawConnection(){
 const down=!connected&&lastUpdate!==null;
 $('#banner').hidden=!down;if(down)$('#banner').textContent=`No connection. Last updated ${clock(lastUpdate)}.`;
 const renewed=session?.lastRenewedAt;
 $('#connection-copy').textContent=connected?`Connected. Updated ${clock(lastUpdate)}.${renewed?` Session renewed ${clock(renewed)}.`:''}`:lastUpdate?'Reconnecting.':'Connecting.';
}
function drawShift(){
 const waiting=jobs.filter(row=>tripStage(row.delivery)==='offer').length,active=jobs.length-waiting;
 const state=connected&&ops?.available?'online':'offline';
 const [label,title,copy]=!ops?unreachable?['No connection','Could not load your shift','Trying again every few seconds.']:['Connecting','Getting your shift','Checking for orders.']
  :!connected?['No connection',ops.available?'You were online':'You were offline','Orders update again when you reconnect.']
  :ops.available?['Online',waiting?(waiting===1?'New order waiting':`${waiting} orders waiting`):active?'Delivering':'Waiting for orders',waiting?'Review below.':'Keep this app open to receive orders.']
  :['Offline',active?'Finish your orders':'Ready to drive?',dropped?'You went offline because the app was in the background for about three minutes. Go online to keep receiving orders.':active?'You will not get new orders. Your accepted ones stay with you.':'Go online to receive orders from local merchants.'];
 $('#shift').dataset.state=ops||lastUpdate?state:'loading';$('#shift').classList.toggle('compact',!!jobs.length&&connected);
 for(const [id,text] of [['#shift-label',label],['#shift-title',title],['#shift-copy',copy]])if($(id).textContent!==text)$(id).textContent=text;
 $('#availability-toggle').textContent=ops?.available?'Go offline':'Go online';
 $('#alerts-nudge').hidden=!ops?.available||alerts;
 $('#today-pay').textContent=todayPnl?money(payWithTip(todayPnl.earnings)):WAIT;
 $('#today-miles').textContent=todayPnl?(todayPnl.miles_tenths/10).toFixed(1):WAIT;
 $('#today-active').textContent=ops?String(active):WAIT;
}
$('#availability-toggle').onclick=()=>{
 if(!ops)return;const next=!ops.available;dropped=false;heartbeatAt=Date.now();
 run('mt_driver_set_available',{p_available:next},next?'You are online.':jobs.length?'You are offline. Finish your current orders.':'You are offline.').then(()=>{if(!next)dropped=false;drawShift()});
};

const orderName=row=>row.merchant_name||'Mi Tierra';
const pickupPlace=row=>row.pickup_address||PICKUP_ADDRESS;
const dropoff=d=>`${d.address}, ${d.city}, IN ${d.zip}`;
const quotedMiles=row=>(row.delivery.distance_meters/1609.344).toFixed(1)+' mi';
const itemText=row=>row.order_items.map(item=>`${item.qty} × ${item.name}`).join(', ');
function sorted(){
 const rank=row=>{const i=ops.batch.indexOf(row.id);return i>=0?i:tripStage(row.delivery)==='pickup'?20:10};
 return jobs.filter(row=>tripStage(row.delivery)!=='offer').map((row,i)=>[rank(row),i,row]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]).map(x=>x[2]);
}
function drawJobs(){
 const root=$('#jobs');if(!ops){if(changed('jobs',null))root.replaceChildren();return}
 const offers=connected?jobs.filter(row=>tripStage(row.delivery)==='offer'):[],active=sorted();
 if(!changed('jobs',[offers,active,ops.batch,[...navigated]]))return;
 const focused=root.contains(document.activeElement);
 const cards=offers.map(offerCard);
 if(active.length)cards.push(orderCard(active[0]));
 for(const row of active.slice(1)){
  const card=h('details',{class:'next'},h('summary',{},h('span',{text:`Next: ${stageTitle(row)}`})),orderCard(row));
  card.open=openCards.has(row.id);card.ontoggle=()=>openCards[card.open?'add':'delete'](row.id);cards.push(card);
 }
 root.replaceChildren(...cards);
 if(focused)$('#shift-title').focus({preventScroll:true});
}
// One figure for the driver: delivery fee plus any tip already paid. Never promise a tip that is not there.
const jobPay=d=>money(d.driver_fee_cents+(d.tip_cents??0)),payNote=d=>d.tip_cents>0?`${money(d.driver_fee_cents)} delivery + ${money(d.tip_cents)} tip`:'your delivery pay';
function offerCard(row){
 const d=row.delivery,name=orderName(row);
 return h('article',{class:'order offer','aria-label':`New order from ${name}`},
  h('div',{class:'order-top'},h('div',{},h('p',{class:'kicker',text:d.test?'TEST ORDER, NO REAL PAY':'New order'}),h('h3',{text:name})),h('p',{class:'pay'},h('strong',{text:jobPay(d)}),h('span',{text:payNote(d)}))),
  h('ol',{class:'legs'},
   h('li',{},h('span',{text:`Pick up ${slotLabel(Date.parse(row.pickup_time))}`}),pickupPlace(row)),
   h('li',{},h('span',{text:`Drop off, ${quotedMiles(row)} from pickup`}),'Customer address after accepting')),
  h('p',{class:'items',text:'Order details after accepting.'}),
  h('div',{class:'stack'},
   h('button',{type:'button',class:'primary','data-live':true,text:'Accept order',onclick:()=>respond(row,true)}),
   h('button',{type:'button','data-live':true,text:'Decline',onclick:()=>respond(row,false)})));
}
function stageTitle(row){const stage=tripStage(row.delivery);return stage==='pickup'?`Pick up at ${orderName(row)}`:stage==='dropoff'?`Deliver to ${row.customer_name}`:`Return to ${orderName(row)}`}
function orderCard(row){
 const d=row.delivery,stage=tripStage(d),name=orderName(row),key=`${row.id}:${d.attempt}:${stage}`,inRoute=ops.batch.includes(row.id);
 const step=stage==='pickup'?0:1,steps=['Pick up',stage==='return'?'Return':'Drop off','Done'];
 const map=h('a',{class:'button'+(navigated.has(key)?'':' primary'),href:tripNavigation(d,pickupPlace(row)),target:'_blank',rel:'noopener noreferrer',text:stage==='dropoff'?'Navigate to customer':stage==='return'?'Navigate back':'Navigate to pickup',onclick:()=>{navigated.add(key);setTimeout(()=>{drawJobs();syncLocks()},400)}});
 const confirmClass=navigated.has(key)?'primary':'';
 const main=stage==='pickup'?h('button',{type:'button',class:confirmClass,'data-live':true,text:'I have the order',onclick:()=>collect(row)})
  :stage==='dropoff'?h('button',{type:'button',class:confirmClass,'data-live':true,text:'Delivered',onclick:()=>deliver(row)}):null;
 const full=!inRoute&&ops.batch.length>=3;
 return h('article',{class:'order','aria-label':`Order ${row.order_number}`,'data-stage':stage},
  h('ol',{class:'steps','aria-label':'Progress'},...steps.map((text,i)=>h('li',{class:i<step?'done':i===step?'now':undefined,'aria-current':i===step?'step':undefined,text}))),
  h('div',{class:'order-top'},h('div',{},h('p',{class:'kicker',text:`${d.test?'TEST, NO REAL PAY · ':''}Order #${row.order_number}`}),h('h3',{text:stageTitle(row)})),stage==='return'?null:h('p',{class:'pay'},h('strong',{text:jobPay(d)}),d.tip_cents>0?h('span',{text:payNote(d)}):null)),
  h('p',{class:'address',text:stage==='dropoff'?dropoff(d):pickupPlace(row)}),
  stage==='dropoff'&&d.notes?h('p',{class:'note',text:d.notes}):null,
  h('p',{class:'custody'+(stage==='return'?' warn':''),text:stage==='pickup'?`${name} has the order. Check the items before you take it.`:stage==='dropoff'?'You have the order.':`You still have the order. Bring it back to ${name}. It clears here when they confirm the return.`}),
  h('p',{class:'items',text:itemText(row)}),
  stage==='pickup'?h('p',{class:'fine',text:`Pickup time ${slotLabel(Date.parse(row.pickup_time))}. Then ${quotedMiles(row)} to ${dropoff(d)}.`}):null,
  h('div',{class:'stack'},map,main),
  h('div',{class:'minor'},
   row.customer_phone?h('a',{class:'button text-button',href:'tel:'+row.customer_phone,text:`Call ${row.customer_name}`}):null,
   stage!=='return'?h('button',{type:'button',class:'text-button','data-live':true,'data-off':full?'1':undefined,text:inRoute?'Remove from route':full?'Route is full':'Add to route',onclick:()=>saveRoute(inRoute?ops.batch.filter(id=>id!==row.id):[...ops.batch,row.id])}):null,
   stage==='dropoff'?h('button',{type:'button',class:'text-button danger','data-live':true,text:'Could not deliver',onclick:()=>fail(row)}):null));
}
const changedOrder='That did not go through. The order may have changed, so check it and try again.';
async function respond(row,accept){
 if(!accept&&!await ask({title:'Decline this order?',body:`It goes back to ${orderName(row)} and you go offline.`,ok:'Decline and go offline',cancel:'Keep it'}))return;
 if(await run('mt_driver_offer',{p_id:row.id,p_attempt:row.delivery.attempt,p_accept:accept},accept?`Accepted. Head to ${orderName(row)}.`:'Declined. You are offline.',changedOrder)&&!accept){dropped=false;drawShift()}
}
const act=(row,event,done,{reason=null,confirm=false}={})=>run('mt_delivery_action',{p_id:row.id,p_event:event,p_attempt:row.delivery.attempt,p_reason:reason,p_confirm:confirm},done,changedOrder);
async function collect(row){
 if(await ask({title:'You have the order?',body:`Order #${row.order_number} from ${orderName(row)}: ${itemText(row)}.`,ok:'Yes, I have it',cancel:'Not yet'}))act(row,'picked_up',`Next stop: ${row.customer_name}.`);
}
async function deliver(row){
 if(await ask({title:'Delivered?',body:`Confirm you handed order #${row.order_number} directly to ${row.customer_name}. ${row.delivery.test?'This is a test order. It adds no real pay.':`This adds ${jobPay(row.delivery)} to today's pay.`}`,ok:'Yes, delivered',cancel:'Not yet'}))act(row,'handed_off',row.delivery.test?'Delivered. Test order, no real pay.':`Delivered. ${jobPay(row.delivery)} added to today.`,{confirm:true});
}
async function fail(row){
 const choices=Object.entries(FAILURE_REASONS).map(([value,label])=>h('label',{class:'choice'},h('input',{type:'radio',name:'reason',value}),h('span',{text:label})));
 const reason=await ask({title:'Could not deliver?',body:`Order #${row.order_number} goes back to ${orderName(row)}. You are not paid for this attempt.`,ok:'Start the return',cancel:'Go back',fields:[h('div',{class:'stack',role:'radiogroup','aria-label':'Reason'},...choices)],read:form=>{if(!form.get('reason'))throw Error('Choose a reason.');return form.get('reason')}});
 if(reason)act(row,'failed',`Take the order back to ${orderName(row)}.`,{reason});
}

const saveRoute=ids=>run('mt_driver_save_batch',{p_ids:ids},'Route saved.');
$('#clear-route').onclick=()=>saveRoute([]);
function drawRoute(){
 const stops=(ops?.batch??[]).map(id=>jobs.find(row=>row.id===id)).filter(Boolean);
 $('#route').hidden=!stops.length;if(!changed('route',stops)||!stops.length)return;
 $('#route-list').replaceChildren(...stops.map((row,i)=>h('li',{},
  h('span',{},`#${row.order_number} ${orderName(row)}`,h('small',{text:row.delivery.address+(row.delivery.status==='picked_up'?', with you':', not picked up yet')})),
  h('span',{class:'route-tools'},...[[-1,'earlier','M6 14.5 12 8.5l6 6'],[1,'later','M6 9.5l6 6 6-6']].map(([delta,word,path])=>{
   const off=i+delta<0||i+delta>=stops.length,button=h('button',{type:'button',class:'icon-button','data-live':true,'data-off':off?'1':undefined,'aria-label':`Move order ${row.order_number} ${word}`,onclick:()=>saveRoute(moveStop(ops.batch,i,delta))});
   const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),shape=document.createElementNS('http://www.w3.org/2000/svg','path');
   svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');shape.setAttribute('d',path);svg.append(shape);button.append(svg);return button;
  })))));
 const pending=stops.find(row=>row.delivery.status!=='picked_up'),map=$('#route-map');
 map.href=pending?navigationUrl(pickupPlace(pending)):navigationUrl(deliveryAddress(stops.at(-1).delivery),stops.slice(0,-1).map(row=>deliveryAddress(row.delivery)));
 map.textContent=pending?`Next pickup: ${orderName(pending)}`:'Open the full route in Maps';map.hidden=stops.length<2;
}

/* ---------- New order sound ---------- */
let alerts=false,audio=null,seen=new Set(),remindedAt=0,wake=null;
function chime(){
 if(!alerts||!audio)return;
 try{for(const [i,pitch] of [660,880,1100].entries()){const tone=audio.createOscillator(),gain=audio.createGain(),at=audio.currentTime+i*.2;tone.frequency.value=pitch;gain.gain.value=.07;tone.connect(gain);gain.connect(audio.destination);tone.start(at);tone.stop(at+.17)}navigator.vibrate?.([180,90,180])}catch{}
}
function announce(){
 const next=new Set(jobs.filter(row=>tripStage(row.delivery)==='offer').map(row=>row.id+':'+row.delivery.attempt)),fresh=[...next].some(id=>!seen.has(id));
 seen=next;if(!next.size)return;
 if(fresh||Date.now()-remindedAt>REMIND_MS){remindedAt=Date.now();chime()}
 if(fresh&&$('[data-tab=drive]').getAttribute('aria-current')===null)toast('New order waiting on Drive.');
}
function setAlerts(on){
 alerts=on;seen=on?seen:new Set();const button=$('#alerts');button.setAttribute('aria-pressed',String(on));button.textContent=on?'Turn off':'Turn on';
 $('#alerts-copy').textContent=on?'On. It repeats while an order is waiting.':'Off. Turn it on at the start of each shift.';$('#alerts-nudge').hidden=on||!ops?.available;keepAwake();
}
async function toggleAlerts(){
 if(alerts){setAlerts(false);return}
 try{audio??=new AudioContext();await audio.resume();setAlerts(true);chime();toast('New order sound is on.')}catch{toast('Sound is not available on this device. Keep Drive in view.',true)}
}
$('#alerts').onclick=toggleAlerts;$('#alerts-nudge').onclick=toggleAlerts;
async function keepAwake(){
 const want=(alerts||(gpsWatch!==null&&!backgroundGps))&&!document.hidden;
 try{if(want&&(!wake||wake.released))wake=await navigator.wakeLock?.request('screen');else if(!want&&wake&&!wake.released)await wake.release()}catch{}
}

/* ---------- Earnings ---------- */
const settings=()=>({gas:$('#gas').valueAsNumber,mpg:$('#mpg').valueAsNumber,reserve:$('#reserve').valueAsNumber});
const SIDES={real:'Real',test:'Test',unclassified:'Not marked'};
const sideOf=value=>{if(value!=='real'&&value!=='test')throw Error('Choose real or test.');return value};
const sideField=()=>h('fieldset',{class:'side-pick'},h('legend',{text:'What was this for?'}),...[['real','Real deliveries'],['test','Test deliveries']].map(([value,label])=>h('label',{},h('input',{type:'radio',name:'side',value}),h('span',{text:label}))));
const report=()=>driverPnl(pnl,{...settings(),target:$('#target-pay').valueAsNumber});
const ready=()=>!!pnl&&loaded?.day===day&&loaded?.period===period;
function setDay(next){
 if(!next||next>maxDay)next=maxDay;if(next<minDay())next=minDay();
 day=next;drawEarnings();drawMileage();syncLocks();epoch++;poll();
}
$('#report-day').onchange=event=>setDay(event.target.value);
$('#mileage-day').onchange=event=>setDay(event.target.value);
for(const button of document.querySelectorAll('[data-shift-day]'))button.onclick=()=>setDay(addDays(day,Number(button.dataset.shiftDay)));
for(const button of document.querySelectorAll('[data-period]'))button.onclick=()=>{period=button.dataset.period;drawEarnings();syncLocks();epoch++;poll()};
for(const id of ['gas','mpg','reserve','target-pay'])$('#'+id).oninput=()=>{drawEarnings();scenario()};
function drawEarnings(){
 for(const input of [$('#report-day'),$('#mileage-day')]){input.min=minDay();input.max=maxDay;if(input.value!==day&&document.activeElement!==input)input.value=day}
 $('[data-shift-day="-1"]').disabled=day<=minDay();$('[data-shift-day="1"]').disabled=day>=maxDay;
 for(const button of document.querySelectorAll('[data-period]'))button.setAttribute('aria-pressed',String(button.dataset.period===period));
 const name=day===maxDay?'today':dayName(day);
 $('#takehome-label').textContent=period==='day'?`Estimated take-home, ${name}`:`Estimated take-home, ${period} to date`;
 $('#takehome-range').textContent=period==='day'?'':`${dayName(periodStart())} to ${dayName(day)}`;
 $('#expense-day').textContent=name;
 const ok=ready();
 for(const id of ['add-hours','add-expense'])$('#'+id).dataset.off=ok?'':'1';
 for(const id of ['export','pnl-export'])$('#'+id).disabled=!ok;
 if(!ok){delete drawn.earnings;for(const id of ['takehome','e-orders','e-miles','e-hours','e-per-hour','target-fee'])$('#'+id).textContent=WAIT;for(const id of ['sum','pnl-cash','pnl-miles','pnl-merchants','expense-list'])$('#'+id).replaceChildren();for(const id of ['unmarked','test-work'])$('#'+id).hidden=true;return}
 const p=report();if(!changed('earnings',[p,pnl.earnings,pnl.test,pnl.unclassified,pnl.merchants,dayPnl.expenses,dayPnl.test?.expenses,day,period]))return;
 const vehicle=p.normalized===null?null:p.normalized-p.other,rate=p.ordersPerHour;
 const unknown=Object.values(p.unmarked).some(Boolean);$('#takehome').textContent=p.profit===null?(p.unmarked.miles||p.unmarked.expenses?'Unknown':'N/A'):money(p.profit);
 $('#sum').replaceChildren(line(p.tips?'Pay earned, tips included':'Delivery pay earned',money(p.gross)),...(p.tips?[line('Tips in that total',money(p.tips))]:[]),line('Fuel and repair estimate',p.miles||vehicle===null?less(vehicle):p.orders?'Log miles to include':money(0)),...(p.other?[line('Other expenses you entered',less(p.other))]:[]),...(p.unmarked.miles||p.unmarked.expenses?[line('Some entries are not marked real or test','')]:p.profit===null?[line('Check your vehicle cost settings','')]:[]));
 $('#e-orders').textContent=p.orders;$('#e-miles').textContent=p.miles.toFixed(1);$('#e-hours').textContent=Number(p.hours.toFixed(2));$('#e-per-hour').textContent=money(p.profitPerHour);
 drawUnmarked(unknown);drawTestWork();
 $('#pnl-cash').replaceChildren(line('Pay earned',money(p.gross)),...Object.entries(EXPENSE_CATEGORIES).filter(([key])=>p.buckets[key]).map(([key,label])=>line(label,less(p.buckets[key]))),line('Expenses you entered',less(p.actual)),line('Left after recorded expenses',money(p.cashMargin),'total'));
 $('#pnl-miles').replaceChildren(line('Pay earned',money(p.gross)),line('Fuel and repair reserve',less(vehicle)),line('Other expenses you entered',less(p.other)),line('Estimated take-home',money(p.profit),'total'),line('Per delivery',money(p.profitPerOrder)),line('Deliveries per hour',rate===null?'N/A':rate.toFixed(2)));
 $('#pnl-merchants').replaceChildren(...(pnl.merchants??[]).map(m=>line(`${m.name}, ${m.orders} ${m.orders===1?'delivery':'deliveries'}`,money(payWithTip(m)))));
 $('#target-fee').textContent=money(p.requiredPerOrder);
 const listed=[...dayPnl.expenses,...(dayPnl.test?.expenses??[]).map(x=>({...x,test:true}))];
 $('#expense-list').replaceChildren(...(listed.length?listed.map(x=>entry((x.test?'Test: ':'')+(EXPENSE_CATEGORIES[x.category]??'Expense'),money(x.cents),`Remove ${money(x.cents)} expense`,()=>remove('expense','mt_driver_void_expense',{p_id:x.id}))):[h('p',{class:'empty',text:'No expenses entered.'})]));
}
const entry=(label,value,aria,onclick)=>h('div',{class:'entry'},h('span',{text:label}),h('strong',{text:value}),h('button',{type:'button',class:'text-button','data-live':true,'aria-label':aria,text:'Remove',onclick}));
async function remove(what,name,args){if(await ask({title:`Remove this ${what}?`,body:'Your totals will update.',ok:'Remove',cancel:'Keep it'}))run(name,args,'Removed.')}
// Entries from before the app asked. The driver removes each one and saves it again the right way.
const UNMARKED={odometer:['miles',x=>`${(x.amount/10).toFixed(1)} mi`,x=>['mt_driver_void_mileage',{p_id:x.id}]],gps:['GPS miles',x=>`${(x.amount/10).toFixed(1)} mi`,x=>['mt_driver_gps_void',{p_id:x.id}]],
 hours:['hours',x=>`${Number((x.amount/60).toFixed(2))} h`,x=>['mt_driver_void_minutes',{p_day:x.day}]],expense:['expense',x=>money(x.amount),x=>['mt_driver_void_expense',{p_id:x.id}]]};
function drawUnmarked(show){
 $('#unmarked').hidden=!show;
 $('#unmarked-list').replaceChildren(...(show?pnl.unclassified.entries:[]).map(x=>{const [what,amount,args]=UNMARKED[x.kind],label=x.kind==='expense'?EXPENSE_CATEGORIES[x.category]??'Expense':what[0].toUpperCase()+what.slice(1);return entry(`${label}, ${dayName(x.day)}`,amount(x),`Remove ${amount(x)} not marked`,()=>remove(what,...args(x)))}));
}
function drawTestWork(){
 const t=pnl.test,cost=(t?.expenses??[]).reduce((sum,x)=>sum+x.cents,0),show=!!t&&(t.earnings.orders>0||t.miles_tenths>0||t.minutes>0||cost>0);$('#test-work').hidden=!show;
 $('#test-lines').replaceChildren(...(show?[line('Test deliveries',String(t.earnings.orders)),line('Pretend pay, tips included',money(payWithTip(t.earnings))),line('Miles',(t.miles_tenths/10).toFixed(1)),line('Hours',String(Number((t.minutes/60).toFixed(2)))),line('Expenses you entered',money(cost))]:[]));
}
$('#add-hours').onclick=async()=>{
 const target=day,input=h('input',{id:'hours-input',name:'hours',type:'number',min:'0',max:'24',step:'any',inputmode:'decimal',value:''}),side=sideField(),logged=from=>from?.minutes?String(Number((from.minutes/60).toFixed(2))):'';
 side.onchange=event=>{input.value=logged(event.target.value==='test'?dayPnl.test:dayPnl)};
 const minutes=await ask({title:`Hours for ${dayName(target)}`,body:'Your total for the day, with waiting and the drive back. Real and test hours are saved apart. This replaces what you logged before for the one you choose.',ok:'Save hours',fields:[side,h('div',{},h('label',{for:'hours-input',text:'Total hours'}),input)],read:data=>{const mode=sideOf(data.get('side')),hours=input.valueAsNumber;if(!Number.isFinite(hours)||hours<0||hours>24)throw Error('Enter 0 to 24 hours.');return {mode,total:Math.round(hours*60)}}});
 if(minutes)run('mt_driver_set_minutes',{p_day:target,p_minutes:minutes.total,p_mode:minutes.mode},'Hours saved.','Those hours did not save. Real and test hours together cannot pass 24 in a day.');
};
let pendingExpense=null,pendingMileage=null;
$('#add-expense').onclick=async()=>{
 const target=day,select=h('select',{id:'expense-category',name:'category'},...Object.entries(EXPENSE_CATEGORIES).map(([value,label])=>h('option',{value,text:label}))),amount=h('input',{id:'expense-amount',name:'amount',type:'number',min:'.01',max:'10000',step:'.01',inputmode:'decimal'});
 const value=await ask({title:`Expense for ${dayName(target)}`,body:'Enter only the part you spent on deliveries.',ok:'Save expense',fields:[sideField(),h('div',{},h('label',{for:'expense-amount',text:'Amount, $'}),amount),h('div',{},h('label',{for:'expense-category',text:'Type'}),select)],read:data=>{const mode=sideOf(data.get('side')),cents=Math.round(amount.valueAsNumber*100);if(!Number.isFinite(cents)||cents<1||cents>1_000_000)throw Error('Enter an amount from $0.01 to $10,000.');return {mode,category:select.value,cents}}});
 if(!value)return;
 const key=[target,value.mode,value.category,value.cents].join(':');if(pendingExpense?.key!==key)pendingExpense={key,id:crypto.randomUUID()};
 if(await run('mt_driver_add_expense',{p_id:pendingExpense.id,p_day:target,p_category:value.category,p_cents:value.cents,p_mode:value.mode},'Expense saved.'))pendingExpense=null;
};
const dollars=cents=>cents===null?'':(cents/100).toFixed(2);
$('#export').onclick=()=>{
 if(!ready())return;const e=ops.earnings,t=mileageTotals(ops.mileage.filter(x=>x.mode==='real'),e,settings()),left=mileageTotals(ops.mileage.filter(x=>x.mode!=='real'&&x.mode!=='test'),e).miles,known=left===0,test=mileageTotals(ops.mileage.filter(x=>x.mode==='test'),e).miles;
 downloadCsv(`hoc-driver-${day}.csv`,[['date','completed_orders','driver_accrued_with_tips_usd','tips_usd','business_miles','estimated_vehicle_cost_usd','estimated_driver_net_usd','miles_not_marked_real_or_test','test_orders_not_counted','test_pretend_pay_usd','test_miles_not_counted'],[day,e.orders,dollars(payWithTip(e)),dollars(e.tip_cents??0),t.miles.toFixed(1),known?dollars(t.cost):'Unknown',known?dollars(t.net):'Unknown',left.toFixed(1),ops.test_earnings?.orders??0,dollars(payWithTip(ops.test_earnings??{driver_cents:0})),test.toFixed(1)]]);
};
$('#pnl-export').onclick=()=>{
 if(!ready())return;const p=report(),u=p.unmarked,cost=u.miles||u.expenses,or=(value,unknown)=>unknown?'Unknown':dollars(value),t=pnl.test;
 downloadCsv(`hoc-pnl-${period}-${day}.csv`,[['Line','Value'],['Period start',periodStart()],['Period end',day],['Driver revenue accrued, tips included',dollars(p.gross)],['Tips in that total',dollars(p.tips)],...Object.entries(p.buckets).map(([key,cents])=>[EXPENSE_CATEGORIES[key],dollars(cents)]),['Recorded expenses',dollars(p.actual)],['Margin after recorded expenses',or(p.cashMargin,u.expenses)],['Normalized vehicle + other cost',or(p.normalized,cost)],['Normalized driver profit',or(p.profit,cost)],['Business miles',p.miles],['Work hours',p.hours],['Orders',p.orders],...(pnl.merchants??[]).flatMap(m=>[[m.name+' driver accrued',dollars(payWithTip(m))],[m.name+' orders',m.orders]]),['Profit per hour',or(p.profitPerHour,cost||u.hours)],['Required driver fee per order',or(p.requiredPerOrder,cost||u.hours)],['Not marked real or test: miles',(pnl.unclassified?.miles_tenths??0)/10],['Not marked real or test: hours',(pnl.unclassified?.minutes??0)/60],['Not marked real or test: expenses',dollars((pnl.unclassified?.expenses??[]).reduce((sum,x)=>sum+x.cents,0))],...(t?[['Test, not counted: orders',t.earnings.orders],['Test, not counted: pretend pay',dollars(payWithTip(t.earnings))],['Test, not counted: miles',t.miles_tenths/10],['Test, not counted: hours',t.minutes/60],['Test, not counted: expenses',dollars(t.expenses.reduce((sum,x)=>sum+x.cents,0))]]:[])]);
};
function scenario(){
 const [orders,fee,miles,extra,target]=['scenario-orders','scenario-fee','scenario-miles','scenario-overhead','target-pay'].map(id=>$('#'+id).valueAsNumber),{gas,mpg,reserve}=settings();
 const good=[orders,fee,miles,extra,target,gas,mpg,reserve].every(Number.isFinite)&&orders>0&&fee>=0&&miles>=0&&extra>=0&&target>=0&&gas>=0&&mpg>0&&reserve>=0;
 const costs=miles*orders*(gas/mpg+reserve)+extra,needed=Math.ceil(100*(target+costs)/orders);
 $('#scenario-profit').textContent=good?money(Math.round(100*(orders*fee-costs))):'N/A';$('#scenario-required').textContent=good?money(needed):'N/A';$('#scenario-customer').textContent=good?money(needed+100):'N/A';
}
for(const id of ['scenario-orders','scenario-fee','scenario-miles','scenario-overhead'])$('#'+id).oninput=scenario;

/* ---------- Mileage ---------- */
const mixed='GPS and odometer miles cannot be combined on one day. Remove the other entry for that day first.';
const mileageFailed='Those miles did not save. A day can use GPS or odometer readings, not both, and readings cannot overlap.';
const usesOther=(target,source)=>ready()&&day===target&&ops.mileage.some(x=>(x.source==='gps'?'gps':'odometer')!==source);
function drawMileage(){
 const ok=!!ops&&loaded?.day===day;$('#mileage-save').dataset.off=ok?'':'1';
 if(!ok){delete drawn.mileage;$('#mileage-list').replaceChildren(h('p',{class:'empty',text:'Loading miles.'}));return}
 if(!changed('mileage',[day,ops.mileage]))return;
 const miles=x=>((x.end_tenths-x.start_tenths)/10).toFixed(1)+' mi',tenths=n=>(n/10).toFixed(1);
 $('#mileage-list').replaceChildren(...(ops.mileage.length?ops.mileage.map(x=>entry(`${SIDES[x.mode]??SIDES.unclassified}: `+(x.source==='gps'?'GPS, reviewed by you':`${tenths(x.start_tenths)} to ${tenths(x.end_tenths)}`),miles(x),`Remove ${miles(x)}`,()=>remove('mileage entry',x.source==='gps'?'mt_driver_gps_void':'mt_driver_void_mileage',{p_id:x.id}))):[h('p',{class:'empty',text:day===maxDay?'No miles logged today.':`No miles logged for ${dayName(day)}.`})]));
}
$('#mileage-form').onsubmit=async event=>{
 event.preventDefault();if(saving||loaded?.day!==day)return;const form=event.target,data=new FormData(form);
 try{
  const start=odometerTenths(data.get('start')),end=odometerTenths(data.get('end'));
  if(end<=start||end-start>5000)throw Error('The end reading must be higher than the start, up to 500 miles.');
  if(usesOther(day,'odometer'))throw Error(mixed);
  const mode=sideOf(data.get('side')),key=[day,mode,start,end].join(':');if(pendingMileage?.key!==key)pendingMileage={key,id:crypto.randomUUID()};
  if(await run('mt_driver_log_mileage',{p_id:pendingMileage.id,p_day:day,p_start:start,p_end:end,p_mode:mode},'Miles saved.',mileageFailed)){pendingMileage=null;form.reset()}
 }catch(error){toast(error.message,true)}
};

// In a browser GPS runs only while the page is visible. Coordinates stay in memory; only a reviewed total is sent.
let gpsWatch=null,gps=newGpsState(),gpsRun=null,gpsReview=null,gpsNote='',gpsError=false;
const gpsMiles=()=>(gps.meters/1609.344).toFixed(1);
function drawGps(){
 const on=gpsWatch!==null,state=gpsReview?'review':on?gps.quality:gpsError?'error':'off';
 $('#tracker').dataset.state=state;
 const label={review:'Review your miles',good:'Tracking',weak:'Weak GPS signal',waiting:'Looking for GPS',gap:'Paused, looking for GPS',error:'Tracking stopped',off:'GPS off'}[state];
 if($('#gps-state').textContent!==label)$('#gps-state').textContent=label;
 $('#gps-miles').textContent=gpsMiles();
 $('#gps-detail').textContent=gpsNote||(on?(state==='good'?backgroundGps?'You can use Maps or lock your phone. Tracking keeps going.':'Keep this screen open while you drive.':'Miles are not being counted until the signal is good.'):'Start when a business run begins and stop when you are back.');
 $('#gps-detail').hidden=!!gpsReview;$('#gps-start').hidden=on||!!gpsReview;$('#gps-stop').hidden=!on;$('#gps-review').hidden=!gpsReview;
 $('#gps-shortcut').hidden=!on&&!gpsReview;$('#gps-line-text').textContent=gpsReview?`Review ${gpsMiles()} miles`:state==='good'?`Tracking, ${gpsMiles()} miles`:label;
}
function stopWatch(){if(gpsWatch!==null){gpsSource?.clearWatch(gpsWatch);gpsWatch=null}keepAwake()}
function resetGps(note='',error=false){stopWatch();gps=newGpsState();gpsRun=gpsReview=null;gpsNote=note;gpsError=error;$('#gps-review').reset();drawGps()}
function reviewGps(){
 if(!gpsRun)return;stopWatch();gpsReview={...gpsRun};gpsNote='';const tenths=gpsTenths(gps);
 $('#gps-reviewed').value=tenths?(tenths/10).toFixed(1):'';
 $('#gps-review-copy').textContent=(tenths?`GPS measured about ${(tenths/10).toFixed(1)} miles on ${dayName(gpsReview.day)}.`:'GPS did not measure any distance. Enter the miles yourself, or discard this run.')+(gps.gaps?` The signal dropped ${gps.gaps===1?'once':gps.gaps+' times'}, so it may be low.`:'')+(tenths?' Check it against your odometer and correct it if needed.':'');
 drawGps();
}
$('#gps-start').onclick=()=>{
 if(!session?.active||gpsWatch!==null||gpsReview)return;
 if(!gpsSource){resetGps(nativeGps||native?'GPS is not available. Update Android System WebView, or enter odometer readings.':'This device has no location service. Enter odometer readings instead.',true);return}
 gps=newGpsState();gpsRun={id:crypto.randomUUID(),day:columbusDate()};gpsNote='';gpsError=false;
 gpsWatch=gpsSource.watchPosition((position,more)=>{
  if(gpsWatch===null||(document.hidden&&!backgroundGps))return;gps=samplePosition(gps,position);gpsNote='';if(!more)drawGps();
 },error=>{
  if(gpsWatch===null)return;gps=pauseGps(gps);
  const note=nativeGps&&error.message?error.message:error.code===1?'Location is blocked. Allow precise location for HOC Driver in your phone settings, then start again. You can also enter odometer readings.':'No GPS signal. Check that Location is on and that you can see the sky.';
  if(error.code===1||error.terminal){if(gps.meters>0){reviewGps();toast(note,true)}else resetGps(note,true)}else{gpsNote=note;drawGps()}
 },{enableHighAccuracy:true,maximumAge:0,timeout:15000});
 keepAwake();drawGps();
};
$('#gps-stop').onclick=reviewGps;
$('#gps-discard').onclick=async()=>{if(await ask({title:'Discard this run?',body:'These miles will not be saved.',ok:'Discard',cancel:'Keep it'}))resetGps()};
$('#gps-review').onsubmit=async event=>{
 event.preventDefault();if(!gpsReview||!session?.active)return;
 const run_=gpsReview,value=$('#gps-reviewed').valueAsNumber,tenths=Math.round(value*10);
 if(!Number.isFinite(value)||tenths<1||tenths>5000||Math.abs(value*10-tenths)>1e-6){toast('Enter 0.1 to 500 miles, to one decimal place.',true);return}
 if(usesOther(run_.day,'gps')){toast(mixed,true);return}
 let mode;try{mode=sideOf(new FormData(event.target).get('side'))}catch(error){toast(error.message,true);return}
 if(await run('mt_driver_gps_log',{p_id:run_.id,p_day:run_.day,p_miles:tenths,p_mode:mode},'Miles saved.',mileageFailed)){resetGps();setDay(run_.day)}
};

/* ---------- Frame ---------- */
function tab(name){
 for(const button of document.querySelectorAll('[data-tab]'))button.dataset.tab===name?button.setAttribute('aria-current','page'):button.removeAttribute('aria-current');
 for(const view of document.querySelectorAll('[data-view]'))view.hidden=view.dataset.view!==name;
 window.scrollTo(0,0);
}
for(const button of document.querySelectorAll('[data-tab]'))button.onclick=()=>tab(button.dataset.tab);
$('#gps-shortcut').onclick=()=>{tab('mileage');$('#mileage-title').focus({preventScroll:true})};
$('#open-settings').onclick=()=>$('#settings').showModal();
$('#close-settings').onclick=()=>$('#settings').close();
$('#refresh').onclick=async event=>{
 if(!session?.active)return;event.target.disabled=true;
 try{await session.renew();await poll();if(connected)toast('Up to date.')}catch{if(session.active)toast('Could not refresh. Check your connection.',true)}finally{event.target.disabled=false}
};
$('#version-copy').textContent=native?`HOC Driver for Android ${native}. It checks for updates when it opens.`:`HOC Driver ${APP_VERSION}. You always get the latest version when you open this page.`;
if(vault)$('#login-help').textContent='Remember me keeps an encrypted sign-in on this phone, opened by your face, fingerprint or phone PIN. Your password is never saved.';
if(backgroundGps){
 $('#gps-help').textContent='Tracking keeps going while you use other apps or lock your phone, until you tap Stop and review. Closing HOC Driver from your recent apps ends the run and loses its miles. Your location stays on this phone. Only the total you review is saved.';
 $('#bubble-row').hidden=false;$('#bubble').onclick=()=>window.HOCNativeLocation.postMessage('bubble');
}
$('#exports').hidden=!!native;$('#exports-native').hidden=!native;
let installPrompt=null;
if(!native){
 window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;$('#install-row').hidden=false});
 window.addEventListener('appinstalled',()=>{$('#install-row').hidden=true});
 $('#install-app').onclick=async()=>{const prompt=installPrompt;installPrompt=null;$('#install-row').hidden=true;await prompt?.prompt()};
 if('serviceWorker'in navigator)navigator.serviceWorker.register('/driver-sw.js',{scope:'/'}).catch(()=>{});
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){if(gpsWatch!==null&&!backgroundGps){gps=pauseGps(gps);drawGps()}}else poll();
 keepAwake();
});
window.addEventListener('beforeunload',event=>{if(gpsWatch!==null||gpsReview)event.preventDefault()});
window.addEventListener('online',poll);
window.addEventListener('offline',()=>{if(session?.active&&lastUpdate){connected=false;drawAll()}});
setInterval(poll,POLL_MS);
drawGps();scenario();boot();
