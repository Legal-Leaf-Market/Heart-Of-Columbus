import {pickupSlots,slotLabel,readDemo,writeDemo,money,CATALOG,availableOn} from './pickup-core.mjs';
import {newDeliveryDemo,readDeliveryDemo,writeDeliveryDemo,quoteDelivery,DEMO_DISTANCE} from './delivery-core.mjs';
const $=s=>document.querySelector(s), dialog=$('#pickup-dialog');
const tr=(en,es)=>document.documentElement.lang==='es'?es:en;
const demoOnly=location.pathname.startsWith('/preview/');let quote=null,live=false,delivery={enabled:false},catalog=CATALOG,requestId=null,active=false;
const mode=$('#pickup-mode'),contact=$('#pickup-contact'),form=$('#pickup-form'),submit=$('#pickup-submit'),result=$('#pickup-result'),select=$('#pickup-time'),demoLink=$('.staff-demo-link');
const api='/api/pickup',fulfillment=$('#fulfillment'),demoChoice=$('#delivery-demo-choice'),address=$('#delivery-address');
function deliverySelected(){return fulfillment.value==='delivery'}
function configureFulfillment(){
 fulfillment.querySelector('[value=delivery]').disabled=live&&!delivery.enabled;if(live&&!delivery.enabled)fulfillment.value='pickup';
 const selected=deliverySelected();demoChoice.hidden=live||!selected;address.hidden=!live||!selected;for(const x of address.querySelectorAll('input,textarea')){x.disabled=address.hidden;x.required=!address.hidden&&x.name!=='deliveryNotes'}
 demoLink.href=selected&&!live?'delivery-demo.html':'dashboard.html';demoLink.textContent=selected&&!live?tr('Open dispatch and driver demo','Abrir demo de despacho y repartidor'):tr('View staff demo','Ver demostración para personal');
}
fulfillment.addEventListener('change',()=>{quote=null;updateMode();review()});
$('#delivery-dropoff').addEventListener('change',review);
address.addEventListener('input',()=>{quote=null;review()});
$('#delivery-quote').onclick=async()=>{if(!live||!deliverySelected())return;const data=Object.fromEntries(new FormData(form));result.textContent=tr('Checking driving distance…','Calculando la distancia…');try{const r=await fetch(api,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...data,action:'delivery_quote'})});const x=await r.json();if(!r.ok||!x.ok)throw Error(x.error);quote=x;result.textContent='';}catch(e){quote=null;result.textContent=e.message||'Delivery quote unavailable.'}review()};
async function config(){if(demoOnly)return;try{const r=await fetch(api,{cache:'no-store'});if(!r.ok)return;const x=await r.json();live=x.enabled===true;catalog=x.catalog||CATALOG;delivery=x.delivery||{enabled:false};}catch{}}
function fillSlots(){const keep=select.value;select.replaceChildren();for(const ms of pickupSlots().filter(ms=>availableOn(ms,window.mtCart?.items||[],catalog))){const o=new Option(slotLabel(ms,document.documentElement.lang),new Date(ms).toISOString());select.add(o)}if([...select.options].some(o=>o.value===keep))select.value=keep;}
function updateMode(){
  configureFulfillment();
  mode.textContent=live&&deliverySelected()?tr('Delivery within 7.5 driving miles. Check the address for a quote. Mi Tierra will send payment instructions; no order is dispatched until paid.','Entrega hasta 7.5 millas por carretera. Cotice la dirección. Mi Tierra enviará instrucciones de pago; no hay despacho hasta confirmar el pago.'):live?tr('Pickup request. Pay at the counter. Wait for the restaurant to confirm.','Solicitud para recoger. Pague en el mostrador. Espere la confirmación de la tienda.'):tr('Demo only. No order is sent to Mi Tierra, no payment is taken, and no contact information is collected.','Solo demostración. No se envía el pedido, no se cobra y no se recopilan datos de contacto.');
  contact.hidden=!live;for(const i of contact.querySelectorAll('input,textarea')){i.disabled=!live;if(i.name==='customerName'||i.name==='phone')i.required=live}
  demoLink.hidden=live;submit.textContent=live?tr(deliverySelected()?'Request delivery':'Request pickup','Solicitar pedido'):tr(deliverySelected()?'Try a demo delivery order':'Try a demo pickup order','Simular pedido');
  const open=$('#pickup-open');open.textContent=live?tr(delivery.enabled?'Pickup or delivery':'Request pickup','Solicitar pedido'):tr('Pickup or delivery (demo)','Recoger o entrega (demo)');open.dataset.en=live?(delivery.enabled?'Pickup or delivery':'Request pickup'):'Pickup or delivery (demo)';open.dataset.es=live?'Solicitar pedido':'Recoger o entrega (demo)';
}
function review(){
  const items=window.mtCart?.items||[],review=$('#pickup-review');review.replaceChildren();const ul=document.createElement('ul');ul.className='pickup-review';
  let subtotal=0;for(const x of items){const li=document.createElement('li');li.textContent=x.qty+' × '+x.name;if(Number.isInteger(catalog[x.id]?.priceCents)){subtotal+=x.qty*catalog[x.id].priceCents;li.textContent+=' · '+money(x.qty*catalog[x.id].priceCents)}ul.append(li)}review.append(ul);
  const p=document.createElement('p');p.textContent=(live?tr('Estimated subtotal: ','Subtotal estimado: '):tr('Photo-menu reference subtotal: ','Subtotal de referencia según fotos: '))+money(subtotal);review.append(p);if(deliverySelected()){const q=live?quote:quoteDelivery(DEMO_DISTANCE[$('#delivery-dropoff').value]);const d=document.createElement('p');d.textContent=q?.ok?tr('Driving distance: ','Distancia: ')+q.miles+' mi · '+tr('Jake (includes gratuity): ','Jake (incluye propina): ')+money(q.driverFeeCents)+' · Heart of Columbus: '+money(q.hocFeeCents)+' · '+tr('Food + fees: ','Comida + tarifas: ')+money(subtotal+q.totalFeeCents):tr('Check your address to calculate the fee.','Cotice la dirección para calcular la tarifa.');review.append(d)}
  const opt=document.createElement('p');opt.textContent=window.mtCart?.onion?tr('Tacos with onion and cilantro','Tacos con cebolla y cilantro'):tr('Tacos without onion or cilantro','Tacos sin cebolla ni cilantro');review.append(opt);
  submit.disabled=active||!items.length||!select.value||(live&&deliverySelected()&&!quote?.ok);if(!select.value)result.textContent=tr('No pickup times for the selected dishes in the next two days. Try a different order or call Mi Tierra.','No hay horarios para estos platillos en los próximos dos días. Cambie el pedido o llame a Mi Tierra.');
}
function open(){quote=null;form.reset();form.hidden=false;result.textContent='';requestId=crypto.randomUUID();updateMode();fillSlots();review();dialog.showModal()}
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
      const response=await fetch(api,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...data,requestId,confirmedDeliveryFeeCents:quote?.totalFeeCents,items:cart.items.map(({id,qty})=>({id,qty})),onion:cart.onion,pickupTime:when})});
      const x=await response.json();if(!response.ok||!x.ok)throw Error(x.error||tr('Please call Mi Tierra.','Llame a Mi Tierra.'));
      // Accepted native request, not payment or a confirmed conversion. Demo requests never report.
      window.HoCAttribution?.beacon('mi-tierra','order');
      result.textContent=tr('Request received. Order #','Solicitud recibida. Pedido #')+x.orderNumber+(deliverySelected()?tr('. Await payment instructions from Mi Tierra. Delivery is not confirmed until the restaurant verifies payment.','. Espere las instrucciones de pago de Mi Tierra. La entrega no se confirma hasta verificar el pago.'):tr('. Wait for confirmation. Pay at pickup.','. Espere la confirmación. Pague al recoger.'));
    }else if(deliverySelected()){
      const sample=newDeliveryDemo({items:cart.items,dropoff:$('#delivery-dropoff').value,when});writeDeliveryDemo([sample,...readDeliveryDemo()]);
      result.textContent=tr('Sample delivery '+sample.order_number+' created. Open the dispatch and driver demo. No real order was sent.','Entrega de prueba '+sample.order_number+' creada. Abra la demo de despacho. No se envió ningún pedido real.');
    }else{
      const rows=readDemo(),id='DEMO-'+String(Date.now()).slice(-6);
      writeDemo([{id,order_number:id,created_at:new Date().toISOString(),pickup_time:when,order_items:cart.items.map(x=>({...x})),onion:cart.onion,status:'pending',customer_name:'Demo guest',demo:true},...rows]);
      result.textContent=tr('Demo ticket '+id+' created on this device. Open the staff demo to accept it. No real order was sent.','Ticket de prueba '+id+' creado en este dispositivo. Abra la demo para aceptarlo. No se ha enviado ningún pedido real.');
    }
    form.hidden=true;
  }catch(err){result.textContent=live?tr('Could not submit. Please call Mi Tierra or try again.','No se pudo enviar. Llame o inténtelo de nuevo.'):tr('Demo storage unavailable on this device.','No se puede guardar la demo en este dispositivo.');}
  finally{active=false;if(!form.hidden)review()}
});
await config();updateMode();

