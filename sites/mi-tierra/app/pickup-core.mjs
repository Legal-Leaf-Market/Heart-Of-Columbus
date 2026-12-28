// Only the owners may approve this catalog and its prices. It stays off until then.
export const CATALOG_APPROVED = false;
export const CATALOG = Object.freeze(Object.fromEntries([
  ['asada','Tacos de asada'],['pastor','Tacos al pastor'],['pollo','Tacos de pollo'],
  ['cachete','Tacos de cachete'],['arrachera','Tacos de arrachera marinada'],
  ['torta','Torta al pastor'],['tpuerco','Tamales de puerco'],['tpollo','Tamales de pollo']
].map(([id,name])=>[id,{id,name,priceCents:null}])));
export const TZ='America/Indiana/Indianapolis';
const fmt=new Intl.DateTimeFormat('en-US',{timeZone:TZ,year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',hourCycle:'h23'});
function parts(ms){const p=Object.fromEntries(fmt.formatToParts(ms).map(x=>[x.type,x.value]));return [+p.year,+p.month,+p.day,+p.hour,+p.minute]}
function zoned(y,m,d,h,min){let want=Date.UTC(y,m-1,d,h,min),g=want;for(let i=0;i<2;i++){const [yy,mm,dd,hh,mi]=parts(g);g+=want-Date.UTC(yy,mm-1,dd,hh,mi)}return g}
export function pickupSlots(now=Date.now(),lead=20){
  let [y,m,d]=parts(now),out=[];
  for(let off=0;off<3&&out.length<96;off++){
    const noon=new Date(Date.UTC(y,m-1,d+off,12));let day=[];
    for(let min=9*60+15;min<=21*60-15;min+=15){
      const at=zoned(noon.getUTCFullYear(),noon.getUTCMonth()+1,noon.getUTCDate(),Math.floor(min/60),min%60);
      if(at>=now+lead*60000)day.push(at);
    }
    if(day.length){out.push(...day);if(out.filter(x=>parts(x)[2]!==parts(out[0])[2]).length)break}
  }
  return out;
}
export function slotLabel(ms,lang='en'){return new Intl.DateTimeFormat(lang==='es'?'es-US':'en-US',{timeZone:TZ,weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(ms)}
export function normalizePhone(raw){const d=String(raw??'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');return /^[2-9]\d{2}[2-9]\d{6}$/.test(d)?'+1'+d:null}
const trim=(v,max)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max):'';
export function validatePickup(body,{now=Date.now(),catalog=CATALOG,approved=CATALOG_APPROVED}={}){
  const err=error=>({ok:false,error});
  if(!approved)return err('Online ordering is not approved yet.');
  if(!body||typeof body!=='object'||Array.isArray(body))return err('Invalid order.');
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId||''))return err('Invalid order ID.');
  const customer_name=trim(body.customerName,80),customer_phone=normalizePhone(body.phone);
  if(customer_name.length<2||!customer_phone)return err('Please enter your name and a valid phone number.');
  if(!Array.isArray(body.items)||!body.items.length||body.items.length>8)return err('Please choose menu items.');
  const seen=new Set(),items=[];let subtotal=0,totalQty=0;
  for(const item of body.items){
    const id=item?.id,qty=item?.qty,entry=typeof id==='string'&&Object.hasOwn(catalog,id)?catalog[id]:null;
    if(!entry||seen.has(id)||!Number.isInteger(qty)||qty<1||qty>12||!Number.isInteger(entry.priceCents)||entry.priceCents<1)return err('Please check your cart.');
    seen.add(id);totalQty+=qty;subtotal+=qty*entry.priceCents;items.push({id,name:entry.name,qty,price_cents:entry.priceCents});
  }
  if(totalQty>40)return err('Large order? Please call Mi Tierra.');
  const pickup=Date.parse(body.pickupTime);
  if(!pickupSlots(now,5).includes(pickup))return err('Please choose another pickup time.');
  return {ok:true,order:{request_id:body.requestId,customer_name,customer_phone,pickup_time:new Date(pickup).toISOString(),order_items:items,subtotal_cents:subtotal,onion:body.onion!==false,special_notes:trim(body.notes,300)||null,status:'pending'}};
}
export const DEMO_KEY='mt-pickup-demo-v1';
export function readDemo(){try{const raw=JSON.parse(localStorage.getItem(DEMO_KEY)||'[]');return Array.isArray(raw)?raw.filter(x=>x.demo===true&&Date.now()-Date.parse(x.created_at)<86400000).slice(0,30):[]}catch{return[]}}
export function writeDemo(rows){localStorage.setItem(DEMO_KEY,JSON.stringify(rows.slice(0,30)))}
export const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
