// Test fixture only: an in-memory stand-in for the driver RPCs. Never published (build.mjs copies app/, not tests/).
import {quoteDelivery,FAILURE_REASONS} from '../../app/delivery-core.mjs';
import {columbusDate,EXPENSE_CATEGORIES} from '../../app/driver-ops-core.mjs';
export const TRAINING_MERCHANTS=Object.freeze({
 'mi-tierra':{name:'Mi Tierra',meters:2414,item:'Sample taco order'},
 'cookie-paradise':{name:'Cookie Paradise',meters:6035,item:'Sample cookie order'},
 'apna-kitchen':{name:'Apna Kitchen',meters:8047,item:'Sample Indian dinner'},
 'zwanzigz-pizza-and-brewing':{name:'ZwanzigZ Pizza & Brewing',meters:9656,item:'Sample pizza order'},
 'winnie-mochi-donut':{name:'Winnie Mochi Donut',meters:12070,item:'Sample donut order'}
});
export function createTrainingSession({now=()=>new Date(),uuid=()=>crypto.randomUUID()}={}){
 let available=false,seq=0,rows=[],batch=[],mileage=[],earnings=[],expenses=[],hours={};
 const day=()=>columbusDate(now()),copy=v=>structuredClone(v),requireOk=(v,msg)=>{if(!v)throw Error(msg||'Training action unavailable.')},active=r=>['assigned','picked_up','failed'].includes(r.delivery.status);
 const total=es=>({orders:es.length,driver_cents:es.reduce((sum,e)=>sum+e.driver_cents,0),tip_cents:es.reduce((sum,e)=>sum+(e.tip_cents??0),0),hoc_cents:es.reduce((sum,e)=>sum+e.hoc_cents,0)});
 // Null is an older app that did not ask, as in the database.
 const modeOf=a=>{requireOk(a.p_mode===undefined||['real','test'].includes(a.p_mode),'Choose real or test');return a.p_mode??'unclassified'};
 const period=(start,end)=>{
   const inRange=x=>x.day>=start&&x.day<=end,es=earnings.filter(x=>inRange(x)&&!x.test),merchants=Object.entries(TRAINING_MERCHANTS).map(([merchant_id,m])=>({merchant_id,name:m.name,...total(es.filter(e=>e.merchant_id===merchant_id))})).filter(x=>x.orders);
   const side=mode=>({miles_tenths:mileage.filter(x=>!x.voided&&inRange(x)&&x.mode===mode).reduce((sum,x)=>sum+x.end_tenths-x.start_tenths,0),minutes:Object.entries(hours).filter(([k])=>{const [d,m]=k.split('|');return d>=start&&d<=end&&m===mode}).reduce((sum,[,v])=>sum+v,0),expenses:expenses.filter(x=>!x.voided&&inRange(x)&&x.mode===mode)});
   const loose='unclassified',entries=[...mileage.filter(x=>!x.voided&&inRange(x)&&x.mode===loose).map(x=>({kind:x.source,id:x.id,day:x.day,amount:x.end_tenths-x.start_tenths})),...expenses.filter(x=>!x.voided&&inRange(x)&&x.mode===loose).map(x=>({kind:'expense',id:x.id,day:x.day,amount:x.cents,category:x.category})),
    ...Object.entries(hours).filter(([k,v])=>{const [d,m]=k.split('|');return d>=start&&d<=end&&m===loose&&v>0}).map(([k,v])=>({kind:'hours',id:null,day:k.split('|')[0],amount:v}))];
   return {earnings:total(es),merchants,...side('real'),test:{...side('test'),earnings:total(earnings.filter(x=>inRange(x)&&x.test))},unclassified:{...side(loose),entries}};
 };
 function addOffer(slug,{tipCents=0,test=false}={}){
  requireOk(available,'Go online before simulating a dispatch.');requireOk(Object.hasOwn(TRAINING_MERCHANTS,slug),'Choose a sample merchant.');requireOk(rows.filter(active).length<10,'Finish some sample jobs first.');
  const m=TRAINING_MERCHANTS[slug],q=quoteDelivery(m.meters),id=uuid();
  rows.push({id,order_number:'SIM-'+String(++seq).padStart(3,'0'),merchant_id:slug,merchant_name:m.name,pickup_address:m.name+' · fictional pickup',customer_name:'Training customer',customer_phone:'',pickup_time:now().toISOString(),order_items:[{id:'sample',name:m.item,qty:1}],subtotal_cents:2000,delivery:{address:'Fictional drop-off '+seq,city:'Columbus',state:'IN',zip:'47201',notes:'Practice only. Do not navigate or contact anyone.',distance_meters:q.distanceMeters,tip_cents:tipCents,driver_fee_cents:q.driverFeeCents,hoc_fee_cents:q.hocFeeCents,test,status:'assigned',attempt:1,driver_accepted:false}});
  return id;
 }
 function returnToCounter(id){const r=rows.find(x=>x.id===id);requireOk(r?.delivery.status==='failed','Return only a failed delivery.');r.delivery.status='returned';batch=batch.filter(x=>x!==id);}
 function reset(){available=false;seq=0;rows=[];batch=[];mileage=[];earnings=[];expenses=[];hours={}}
 async function request(path,{body='{}'}={}){
   requireOk(path.startsWith('/rest/v1/rpc/'),'Training calls must be local RPC simulations.');const method=path.split('/').at(-1),a=JSON.parse(body),r=rows.find(x=>x.id===a.p_id);
   switch(method){
    case 'mt_driver_jobs':return copy(rows.filter(active));
    case 'mt_driver_operations':return copy({available,batch:batch.filter(id=>rows.some(x=>x.id===id&&x.delivery.driver_accepted&&['assigned','picked_up'].includes(x.delivery.status))),earnings:period(a.p_day,a.p_day).earnings,test_earnings:period(a.p_day,a.p_day).test.earnings,mileage:mileage.filter(x=>x.day===a.p_day&&!x.voided)});
    case 'mt_driver_pnl':return copy(period(a.p_start,a.p_end));
    case 'mt_driver_heartbeat':return available;
    case 'mt_driver_set_available':requireOk(typeof a.p_available==='boolean');return available=a.p_available;
    case 'mt_driver_offer':requireOk(r&&r.delivery.status==='assigned'&&r.delivery.attempt===a.p_attempt&&typeof a.p_accept==='boolean');if(a.p_accept)r.delivery.driver_accepted=true;else{r.delivery.status='ready';r.delivery.driver_accepted=false;available=false;batch=batch.filter(x=>x!==r.id)}return true;
    case 'mt_delivery_action':{
      requireOk(r&&r.delivery.attempt===a.p_attempt);const d=r.delivery;
      if(a.p_event==='picked_up'){requireOk(d.status==='assigned'&&d.driver_accepted,'Accept before collecting.');d.status='picked_up'}
      else if(a.p_event==='handed_off'){requireOk(d.status==='picked_up'&&a.p_confirm,'Confirm custody and handoff.');d.status='handed_off';earnings.push({test:d.test,day:day(),merchant_id:r.merchant_id,driver_cents:d.driver_fee_cents,tip_cents:d.tip_cents,hoc_cents:d.hoc_fee_cents});batch=batch.filter(x=>x!==r.id)}
      else if(a.p_event==='failed'){requireOk(d.status==='picked_up'&&Object.hasOwn(FAILURE_REASONS,a.p_reason));d.status='failed';batch=batch.filter(x=>x!==r.id)}
      else throw Error('Driver action unavailable.');return {status:d.status,attempt:d.attempt};
    }
    case 'mt_driver_save_batch':requireOk(Array.isArray(a.p_ids)&&a.p_ids.length<=3&&new Set(a.p_ids).size===a.p_ids.length&&a.p_ids.every(id=>rows.some(x=>x.id===id&&x.delivery.driver_accepted&&['assigned','picked_up'].includes(x.delivery.status))),'Only accepted active jobs can be batched.');batch=[...a.p_ids];return true;
    case 'mt_driver_log_mileage':case 'mt_driver_gps_log':{
      const gps=method==='mt_driver_gps_log',entry={id:a.p_id,day:a.p_day,mode:modeOf(a),source:gps?'gps':'odometer',start_tenths:gps?0:a.p_start,end_tenths:gps?a.p_miles:a.p_end};requireOk(Number.isInteger(entry.start_tenths)&&Number.isInteger(entry.end_tenths)&&entry.start_tenths>=0&&entry.end_tenths-entry.start_tenths>0&&entry.end_tenths-entry.start_tenths<=5000);
      const prior=mileage.find(x=>x.id===entry.id);if(prior){requireOk(!prior.voided&&JSON.stringify(prior)===JSON.stringify(entry),'Mileage conflict.');return true}
      requireOk(!mileage.some(x=>!x.voided&&(x.day===entry.day&&x.source!==entry.source||!gps&&x.source==='odometer'&&x.start_tenths<entry.end_tenths&&x.end_tenths>entry.start_tenths)),'Use one mileage method per date; no duplicate odometer miles.');mileage.push(entry);return true;
    }
    case 'mt_driver_void_mileage':case 'mt_driver_gps_void':{const x=mileage.find(x=>x.id===a.p_id);requireOk(x&&!x.voided);x.voided=true;return true}
    case 'mt_driver_add_expense':{requireOk(Object.hasOwn(EXPENSE_CATEGORIES,a.p_category)&&Number.isInteger(a.p_cents)&&a.p_cents>0&&a.p_cents<=1000000);const entry={id:a.p_id,day:a.p_day,category:a.p_category,cents:a.p_cents,mode:modeOf(a)},x=expenses.find(x=>x.id===entry.id);if(x){requireOk(!x.voided&&JSON.stringify(x)===JSON.stringify(entry));return true}expenses.push(entry);return true}
    case 'mt_driver_void_expense':{const x=expenses.find(x=>x.id===a.p_id);requireOk(x&&!x.voided);x.voided=true;return true}
    case 'mt_driver_set_minutes':requireOk(Number.isInteger(a.p_minutes)&&a.p_minutes>=0&&a.p_minutes<=1440);hours[a.p_day+'|'+modeOf(a)]=a.p_minutes;return true;
    case 'mt_driver_void_minutes':delete hours[a.p_day+'|unclassified'];return true;
    default:throw Error('Training RPC unavailable.');
   }
 }
 return {active:true,generation:0,lastRenewedAt:null,request,addOffer,returnToCounter,reset,renew:async()=>true,signOut:reset};
}
