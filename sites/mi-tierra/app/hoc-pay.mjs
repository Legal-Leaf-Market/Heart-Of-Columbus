// HOC Pay sandbox page. It holds no prices, keys or rules of its own: totals come from the
// database, card details stay in provider fields, and results are read back by the server.
import {createStaffSession} from './staff-session.mjs';
import {RESULTS,cardUsable,lines,money,orderView,phone} from './hoc-pay-core.mjs';
import {tipCents} from './delivery-pricing.mjs';
const $=id=>document.getElementById(id),STRIPE_JS='https://js.stripe.com/endive/stripe.js';
let settings,session,library,busy=false,setup=null,quote=null,data={orders:[],cards:[],profile:null,shops:[]};
const el=(parent,tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;parent.append(n);return n};
const button=(parent,text,cls,run)=>{const b=el(parent,'button',text,cls);b.type='button';b.onclick=()=>act(run);return b};
function say(text,bad=false,focus=false){const n=$('notice');n.textContent=text;n.classList.toggle('bad',bad);if(focus&&text)n.focus()}
function locked(message){settings&&($('account').hidden=true,$('signout').hidden=true,$('login').hidden=false);dropSetup();dropQuote();data={orders:[],cards:[],profile:null,shops:[]};for(const id of ['order-list','card-list','address-list'])$(id).replaceChildren();$('person').reset();$('place').reset();if(message)say('Please sign in again.',true)}
// One step at a time, so a double tap can never start a second payment.
async function act(run){
 if(busy)return;busy=true;for(const b of document.querySelectorAll('main button'))b.disabled=true;
 try{await run()}catch(e){if(!$('account').hidden)say(e.kind?e.message:'That did not go through. Check your connection and try again.',true,true)}
 finally{busy=false;for(const b of document.querySelectorAll('main button'))b.disabled=b.dataset.off==='1'}
}
// Cards only, shown open. Link is off because it adds a bank account offer to this form.
const CARD_FORM={layout:{type:'accordion',defaultCollapsed:false},wallets:{link:'never'}};
const rpc=(name,args={})=>session.request('/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(args)});
// Always from the provider's own address, and only once it is needed.
function provider(account){
 library??=new Promise((ok,no)=>{const s=document.createElement('script');s.src=STRIPE_JS;s.onload=()=>window.Stripe?ok(window.Stripe):no(Error('Card service unavailable'));s.onerror=()=>{library=undefined;s.remove();no(Error('Card service unavailable'))};document.head.append(s)});
 return library.then(S=>S(settings.publishableKey,account?{stripeAccount:account}:undefined));
}
async function load(){
 const [orders,cards,profile,shops]=await Promise.all([rpc('hoc_pay_my_orders'),rpc('hoc_pay_my_cards'),rpc('hoc_pay_my_profile'),rpc('hoc_pay_shops')]);
 data={orders,cards,profile,shops};drawOrders();drawStart();drawCards();drawProfile();
}
function drawOrders(){
 const box=$('order-list');box.replaceChildren();
 if(!data.orders.length)el(box,'p','No orders yet.','panel');
 for(const o of data.orders){
  const card=el(box,'article',undefined,'panel');el(card,'h2',o.merchant+' · Order '+o.order_number);
  let rows;try{rows=lines(o)}catch{el(card,'p','This order needs a review before it can be paid.');continue}
  const list=el(card,'dl');for(const [name,c] of [...rows,['Total',o.total_cents]]){const r=el(list,'div',undefined,name==='Total'?'total':'');el(r,'dt',name);el(r,'dd',money(c))}
  const v=orderView(o);el(card,'p',v.text,'state');
  if(v.step==='pay'){
   const usable=data.cards.filter(c=>c.usable&&cardUsable(c));
   if(!usable.length){button(card,'Add a card to pay','primary',()=>show('cards'));continue}
   const set=el(card,'fieldset');el(set,'legend','Pay with');
   usable.forEach((c,i)=>{const l=el(set,'label',undefined,'choice'),r=el(l,'input');r.type='radio';r.name='card-'+o.order_id;r.value=c.id;r.checked=i===0;el(l,'span',name(c))});
   el(card,'p',`${o.merchant} charges your card once for ${money(o.total_cents)}. The driver fee and the Heart of Columbus fee are included${o.tip_cents?', and so is your tip':''}.`,'fine');
   button(card,`Pay ${money(o.total_cents)} in test mode`,'primary',()=>pay(o,set.querySelector('input:checked')?.value));
  }else if(v.step==='unfinished'){
   const row=el(card,'div',undefined,'actions');button(row,'Check payment','',()=>check(o));button(row,'Cancel payment','',()=>stop(o));
  }else if(v.step==='wait')button(card,'Check again','',()=>check(o));
 }
}
function drawStart(){
 const f=$('start').elements,keep=[f.merchant.value,f.address.value],fill=(n,rows)=>{n.replaceChildren();for(const [v,t] of rows){const o=el(n,'option',t);o.value=v}};
 fill(f.merchant,data.shops.map(s=>[s.merchant,s.name]));fill(f.address,data.profile.addresses.map(a=>[a.id,a.label+': '+a.address]));
 [f.merchant,f.address].forEach((n,i)=>{if([...n.options].some(o=>o.value===keep[i]))n.value=keep[i]});
 const ready=data.shops.length&&data.profile.addresses.length;$('start-help').hidden=!!data.profile.addresses.length;$('start').querySelector('button').dataset.off=ready?'':'1';$('start').hidden=!data.shops.length;
}
function dropQuote(){quote=null;$('review').hidden=true;$('review').reset();if(data.shops.length)$('start').hidden=false}
// What the button will charge. Null while the tip is not a plain amount.
const quotedTotal=()=>{const tip=tipCents($('review').elements.tip.value);return tip===null?null:{tip,total:quote.total_cents+tip}};
function drawTotal(){const t=quote&&quotedTotal();$('review-total').textContent=t?money(t.total):'Check the tip'}
$('review').elements.tip.oninput=drawTotal;
$('start').onsubmit=e=>{e.preventDefault();act(async()=>{
 const f=$('start').elements;say('Checking the driving distance…');
 const r=await session.payRequest({action:'quote',quoteId:crypto.randomUUID(),merchant:f.merchant.value,addressId:f.address.value,cart:'sample-small'});
 const box=$('review-lines');box.replaceChildren();for(const [n,c] of lines(r.quote)){const d=el(box,'div');el(d,'dt',n);el(d,'dd',money(c))}
 quote=r.quote;$('review-title').textContent=quote.merchant;$('review-distance').textContent=(quote.distance_meters/1609.344).toFixed(1)+' driving miles. This price is good for 15 minutes.';
 $('start').hidden=true;$('review').hidden=false;drawTotal();say('');
})};
$('review').onsubmit=e=>{e.preventDefault();act(async()=>{
 const t=quotedTotal();if(!t)return say('Enter the tip in dollars and cents, up to $200, or leave it blank.',true,true);
 try{await session.payRequest({action:'checkout',quoteId:quote.quote_id,tipCents:t.tip,totalCents:t.total})}
 catch(e){if(['expired','ordered'].includes(e.kind)){dropQuote();await load()}throw e}
 dropQuote();await load();say('Test order placed. Choose a card to pay.',false,true);
})};
$('review-stop').onclick=()=>act(async()=>{dropQuote();say('')});
const name=c=>c.brand.replaceAll('_',' ').replace(/^./,x=>x.toUpperCase())+' ending in '+c.last4;
async function confirmPayment(o,start){
 // Opens the bank's own verification step when the bank asks for one. Its answer is only a
 // hint: the server reads the real result next, whatever happens here.
 try{const stripe=await provider(start.accountId);await stripe.confirmCardPayment(start.clientSecret)}
 catch{say('The card service did not load. Checking what happened…')}
 return check(o);
}
async function pay(o,consentId){
 if(!consentId)return say('Choose a card first.',true,true);
 say('Starting the test payment…');let start;
 try{start=await session.payRequest({action:'pay',orderId:o.order_id,consentId,totalCents:o.total_cents})}
 catch(e){if(session.active)await load();throw e}
 return start.status==='paid'?finish('paid'):confirmPayment(o,start);
}
async function finish(status){await load();say(RESULTS[status]||RESULTS.unfinished,!['paid','processing','canceled'].includes(status),true)}
async function check(o){
 // The fee record can land a second or two after the charge, so look again before saying so.
 let status;for(let i=0;i<4;i++){if(i)await new Promise(r=>setTimeout(r,1500));({status}=await session.payRequest({action:'check',orderId:o.order_id}));if(status!=='processing')break}
 await finish(status);
 // Offer to pick up an unfinished bank step with the same payment, never a second one.
 if(status==='unfinished')resume(o);
}
function resume(o){
 const i=data.orders.findIndex(x=>x.order_id===o.order_id),row=$('order-list').children[i]?.querySelector('.actions');if(!row)return;
 for(const c of data.cards.filter(c=>c.usable&&cardUsable(c))){const b=button(row,'Continue with '+name(c),'primary',()=>pay(data.orders[i],c.id));row.prepend(b)}
}
async function stop(o){const {status}=await session.payRequest({action:'cancel',attemptId:o.attempt_id});await finish(status)}
function drawCards(){
 const box=$('card-list');box.replaceChildren();
 if(!data.cards.length)el(box,'p','No saved cards.');
 for(const c of data.cards){const row=el(box,'div',undefined,'panel row'),t=el(row,'div');el(t,'strong',name(c));el(t,'p',`Expires ${String(c.exp_month).padStart(2,'0')}/${c.exp_year}`+(c.usable&&cardUsable(c)?'':'. Cannot be used.'),'fine');
  button(row,'Remove','text',async()=>{const r=await session.payRequest({action:'card_remove',consentId:c.id});await load();say(r.pending?'Card removed. An unfinished payment with it is being checked.':'Card removed. It cannot be used again.',false,true)}).setAttribute('aria-label','Remove '+name(c))}
 const t=data.profile?.terms;$('terms').textContent=t?t.body:'Saving a card is not available yet.';$('consent').querySelector('button').dataset.off=t?'':'1';
}
function dropSetup(){setup?.fields.destroy?.();setup=null;$('setup').hidden=true;$('card-fields').replaceChildren();$('consent').hidden=false;$('consent').reset()}
$('consent').onsubmit=e=>{e.preventDefault();act(async()=>{
 const terms=data.profile?.terms;if(!terms||!$('consent').elements.agreed.checked)return say('Agree to the card terms first.',true,true);
 const consentId=crypto.randomUUID(),stripe=await provider(),{clientSecret}=await session.payRequest({action:'card_start',consentId,agreed:true,termsVersion:terms.version});
 const elements=stripe.elements({clientSecret}),fields=elements.create('payment',CARD_FORM);setup={consentId,stripe,elements,fields};
 $('consent').hidden=true;$('setup').hidden=false;fields.mount('#card-fields');say('Enter a test card.');
})};
$('setup').onsubmit=e=>{e.preventDefault();act(async()=>{
 if(!setup)return;const {error}=await setup.stripe.confirmSetup({elements:setup.elements,confirmParams:{return_url:location.origin+location.pathname},redirect:'if_required'});
 if(error)return say(error.type==='validation_error'?'Check the card details.':'The card was not saved. Try again or use another test card.',true,true);
 await session.payRequest({action:'card_finish',consentId:setup.consentId});dropSetup();await load();say('Card saved for future orders.',false,true);
})};
$('setup-stop').onclick=()=>act(async()=>{dropSetup();say('No card was saved.')});
function drawProfile(){
 const p=data.profile,f=$('person').elements;f.name.value=p.name||'';f.phone.value=p.phone?p.phone.slice(2):'';
 const box=$('address-list');box.replaceChildren();if(!p.addresses.length)el(box,'p','No saved addresses.');
 for(const a of p.addresses){const row=el(box,'div',undefined,'panel row'),t=el(row,'div');el(t,'strong',a.label);el(t,'p',`${a.address}, ${a.city}, ${a.state} ${a.zip}`);if(a.notes)el(t,'p',a.notes,'fine');
  button(row,'Remove','text',async()=>{await rpc('hoc_pay_remove_address',{p_id:a.id});await load();say('Address removed.')}).setAttribute('aria-label','Remove '+a.label)}
}
$('person').onsubmit=e=>{e.preventDefault();act(async()=>{const f=$('person').elements,p=phone(f.phone.value);if(!p)return say('Enter a 10 digit US phone number.',true,true);await rpc('hoc_pay_save_profile',{p_name:f.name.value.trim(),p_phone:p});await load();say('Profile saved.')})};
$('place').onsubmit=e=>{e.preventDefault();act(async()=>{const f=$('place').elements;if((data.profile?.addresses.length||0)>=10)return say('Remove an address first. You can save up to 10.',true,true);await rpc('hoc_pay_save_address',{p_id:crypto.randomUUID(),p_label:f.label.value.trim(),p_address:f.address.value.trim(),p_city:f.city.value.trim(),p_zip:f.zip.value.trim(),p_notes:f.notes.value.trim()||null});$('place').reset();await load();say('Address saved.')})};
function show(tab){for(const b of document.querySelectorAll('[data-tab]')){const on=b.dataset.tab===tab;if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');$(b.dataset.tab).hidden=!on}if(tab!=='cards'&&setup)dropSetup();say('')}
for(const b of document.querySelectorAll('[data-tab]'))b.onclick=()=>{if(!busy)show(b.dataset.tab)};
$('login').onsubmit=e=>{e.preventDefault();act(async()=>{
 const f=$('login').elements;say('Signing in…');
 try{await session.signIn(f.email.value.trim(),f.password.value)}catch{return say('Sign in did not work, or this account is not in the test.',true,true)}finally{f.password.value=''}
 $('login').hidden=true;$('account').hidden=false;$('signout').hidden=false;show('orders');await load();
})};
$('signout').onclick=()=>{session.signOut();locked();say('Signed out.')};
try{
 const r=await fetch('/api/hoc-pay',{cache:'no-store',signal:AbortSignal.timeout(15000)}),c=r.ok?await r.json():null;
 if(!c?.enabled||c.sandbox!==true||!/^pk_test_/.test(c.publishableKey||''))say('HOC Pay is not open.');
 else{settings=c;session=createStaffSession({supabaseUrl:c.supabaseUrl,anonKey:c.anonKey,role:'customer',onLock:locked});$('login').hidden=false;say('')}
}catch{say('HOC Pay is not available right now.',true)}
