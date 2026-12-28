import {pickupSlots,slotLabel,readDemo,writeDemo,money,CATALOG,availableOn} from './pickup-core.mjs';
const $=s=>document.querySelector(s), dialog=$('#pickup-dialog');
const tr=(en,es)=>document.documentElement.lang==='es'?es:en;
const demoOnly=location.pathname.startsWith('/preview/');let live=false,catalog=CATALOG,requestId=null,active=false;
const mode=$('#pickup-mode'),contact=$('#pickup-contact'),form=$('#pickup-form'),submit=$('#pickup-submit'),result=$('#pickup-result'),select=$('#pickup-time'),demoLink=$('.staff-demo-link');
const api='/api/pickup';
async function config(){if(demoOnly)return;try{const r=await fetch(api,{cache:'no-store'});if(!r.ok)return;const x=await r.json();live=x.enabled===true;catalog=x.catalog||CATALOG;}catch{}}
function fillSlots(){const keep=select.value;select.replaceChildren();for(const ms of pickupSlots().filter(ms=>availableOn(ms,window.mtCart?.items||[],catalog))){const o=new Option(slotLabel(ms,document.documentElement.lang),new Date(ms).toISOString());select.add(o)}if([...select.options].some(o=>o.value===keep))select.value=keep;}
function updateMode(){
  mode.textContent=live?tr('Pickup request. Pay at the counter. Wait for the restaurant to confirm.','Solicitud para recoger. Pague en el mostrador. Espere la confirmación de la tienda.'):tr('Demo only. No order is sent to Mi Tierra, no payment is taken, and no contact information is collected.','Solo demostración. No se envía el pedido, no se cobra y no se recopilan datos de contacto.');
  contact.hidden=!live;for(const i of contact.querySelectorAll('input,textarea')){i.disabled=!live;if(i.name==='customerName'||i.name==='phone')i.required=live}
  demoLink.hidden=live;submit.textContent=live?tr('Request pickup','Solicitar pedido'):tr('Try a demo pickup order','Simular pedido');
  const open=$('#pickup-open');open.textContent=live?tr('Request pickup','Solicitar pedido'):tr('Pickup order (demo)','Pedido para recoger (demo)');open.dataset.en=live?'Request pickup':'Pickup order (demo)';open.dataset.es=live?'Solicitar pedido':'Pedido para recoger (demo)';
}
function review(){
  const items=window.mtCart?.items||[],review=$('#pickup-review');review.replaceChildren();const ul=document.createElement('ul');ul.className='pickup-review';
  let subtotal=0;for(const x of items){const li=document.createElement('li');li.textContent=x.qty+' × '+x.name;if(Number.isInteger(catalog[x.id]?.priceCents)){subtotal+=x.qty*catalog[x.id].priceCents;li.textContent+=' · '+money(x.qty*catalog[x.id].priceCents)}ul.append(li)}review.append(ul);
  const p=document.createElement('p');p.textContent=(live?tr('Estimated subtotal: ','Subtotal estimado: '):tr('Photo-menu reference subtotal: ','Subtotal de referencia según fotos: '))+money(subtotal);review.append(p);
  const opt=document.createElement('p');opt.textContent=window.mtCart?.onion?tr('Tacos with onion and cilantro','Tacos con cebolla y cilantro'):tr('Tacos without onion or cilantro','Tacos sin cebolla ni cilantro');review.append(opt);
  submit.disabled=active||!items.length||!select.value;if(!select.value)result.textContent=tr('No pickup times for the selected dishes in the next two days. Try a different order or call Mi Tierra.','No hay horarios para estos platillos en los próximos dos días. Cambie el pedido o llame a Mi Tierra.');
}
function open(){form.reset();form.hidden=false;result.textContent='';requestId=crypto.randomUUID();updateMode();fillSlots();review();dialog.showModal()}
$('#pickup-open').addEventListener('click',open);
$('#pickup-close').onclick=()=>dialog.close();
window.addEventListener('mt:language',()=>{updateMode();if(dialog.open){fillSlots();review()}});
form.addEventListener('submit',async e=>{
  e.preventDefault();if(active||!window.mtCart?.items?.length)return;active=true;submit.disabled=true;result.textContent='';
  const cart=window.mtCart, when=select.value;
  if(!pickupSlots().some(x=>new Date(x).toISOString()===when&&availableOn(x,cart.items,catalog))){result.textContent=tr('Pick another available time.','Elija otra hora disponible.');fillSlots();active=false;review();return}
  try{
    if(live){
      const data=Object.fromEntries(new FormData(form));
      const response=await fetch(api,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...data,requestId,items:cart.items.map(({id,qty})=>({id,qty})),onion:cart.onion,pickupTime:when})});
      const x=await response.json();if(!response.ok||!x.ok)throw Error(x.error||tr('Please call Mi Tierra.','Llame a Mi Tierra.'));
      result.textContent=tr('Request received. Order #','Solicitud recibida. Pedido #')+x.orderNumber+tr('. Wait for confirmation. Pay at pickup.','. Espere la confirmación. Pague al recoger.');
    }else{
      const rows=readDemo(),id='DEMO-'+String(Date.now()).slice(-6);
      writeDemo([{id,order_number:id,created_at:new Date().toISOString(),pickup_time:when,order_items:cart.items.map(x=>({...x})),onion:cart.onion,status:'pending',customer_name:'Demo guest',demo:true},...rows]);
      result.textContent=tr('Demo ticket '+id+' created on this device. Open the staff demo to accept it. No real order was sent.','Ticket de prueba '+id+' creado en este dispositivo. Abra la demo para aceptarlo. No se ha enviado ningún pedido real.');
    }
    form.hidden=true;
  }catch(err){result.textContent=live?tr('Could not submit. Please call Mi Tierra or try again.','No se pudo enviar. Llame o inténtelo de nuevo.'):tr('Demo storage unavailable on this device.','No se puede guardar la demo en este dispositivo.');}
  finally{active=false;submit.disabled=false}
});
await config();updateMode();
