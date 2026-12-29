// Practice only: the pretend Shopify buttons under the real tablet. Loaded before the tablet so it can
// reuse the same sign in. It talks to this site only.
const usd=c=>(c/100).toLocaleString('en-US',{style:'currency',currency:'USD'}),box=document.querySelector('#pretend'),real=window.fetch.bind(window);
let token=null,busy=false,last='',said='';
window.fetch=async(url,o)=>{const h=new Headers(o?.headers).get('authorization');if(h&&new URL(url,location.href).origin===location.origin)token=h;const r=await real(url,o);if(r.status===401||String(url).includes('/auth/v1/logout'))token=null;return r};
const el=(p,tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;p.append(x);return x};
const post=async b=>{const r=await real('/api/practice/cookie',{method:'POST',headers:{'content-type':'application/json',authorization:token},body:JSON.stringify(b),cache:'no-store'}),v=await r.json();if(!r.ok)throw Error(v.error);return v};
async function run(action,id){if(busy)return;busy=true;for(const b of box.querySelectorAll('button'))b.disabled=true;try{const v=await post({action,id});said=v.said||'';draw(v,true)}catch(e){said=e.message;last='';await tick(true)}finally{busy=false}}
function fill(sample,address){const f=document.querySelector('#intake'),t=new Date(Date.now()+36e5),local=new Date(t-t.getTimezoneOffset()*6e4).toISOString().slice(0,16);
 const v={externalRef:'TEST-'+Date.now().toString(36).toUpperCase(),subtotal:'27.00',discount:'3.00',tax:'1.89',tip:'5.00',customerName:sample.name,customerPhone:sample.phone,deliveryAddress:address,deliveryCity:sample.city,deliveryZip:sample.zip,deliveryNotes:'',pickupTime:local};
 for(const [k,x] of Object.entries(v)){const i=f.elements[k];if(i)i.value=x}f.dispatchEvent(new Event('input',{bubbles:true}));f.scrollIntoView({behavior:'smooth'})}
const STATE={new:'New',accepted:'Accepted',ready:'Ready',assigned:'Offered to drivers',picked_up:'With the driver',failed:'Coming back',returned:'Back at the counter',handed_off:'Delivered',cancelled:'Cancelled'};
function draw(v,force){const next=JSON.stringify([v.orders,v.owed_cents,said]);if(!force&&next===last)return;last=next;box.replaceChildren();box.hidden=false;
 el(box,'h2','Pretend Shopify (test only)');el(box,'p','No real store, card or customer. Use the sample customer only.');
 const p=el(box,'p');el(p,'label','Sample address ').htmlFor='sample-place';const s=el(p,'select');s.id='sample-place';for(const x of v.sample.places)s.append(new Option(x.address+' ('+x.miles+' miles)',x.address));s.value='2 Practice Lane';
 const f=el(p,'button','Fill in a sample order');f.type='button';f.onclick=()=>fill(v.sample,s.value);
 const m=el(box,'p',said);m.id='pretend-said';m.setAttribute('role','status');el(box,'p','Owed to HOC for delivered test orders: '+usd(v.owed_cents)).id='owed';
 for(const o of v.orders){const c=el(box,'div',undefined,'card');el(c,'h3','#'+o.order_number+' · '+o.code);el(c,'p',STATE[o.status]+' · '+(o.hold?'on hold':o.paid?'paid':'not paid')+' · customer total '+usd(o.total_cents));
  if(o.owed_cents!==null)el(c,'p','Driver gets '+usd(o.driver_fee_cents)+' fee and '+usd(o.tip_cents)+' tip. HOC gets '+usd(o.hoc_fee_cents)+'. You owe '+usd(o.owed_cents)+'. Your food money is yours.');
  const b=(text,action)=>{const x=el(c,'button',text);x.type='button';x.onclick=()=>run(action,o.id)};
  if(o.status==='cancelled'&&o.has_payment)b('Refund everything','refund_all');if(['handed_off','cancelled'].includes(o.status))continue;
  if(!o.has_payment)b('Customer pays','pay');else{b('Send the same notice again','again');b('Customer pays twice','second');b('Refund the food only','refund_food');b('Refund an unclear amount','refund_unclear');b('Refund everything','refund_all');b('Cancel in Shopify','cancel')}
  if(!o.paid){b('Pay the wrong amount','short');b('Mark paid by hand','by_hand');b('Pay too late','late');b('Send a fake notice','bad_signature')}
  if(o.status==='ready')b('Pretend driver delivers it','robot')}}
async function tick(force){if(!token||(!force&&(busy||document.hidden))){if(!token){box.hidden=true;last=''}return}try{draw(await post({action:'board'}))}catch{box.hidden=true;last=''}}
setInterval(tick,3000);
