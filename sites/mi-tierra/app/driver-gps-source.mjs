// Android uses a restricted, main-frame WebMessage listener; web keeps standard geolocation.
const valid=(c,time)=>!!c&&[c.latitude,c.longitude,c.accuracy,time].every(Number.isFinite)&&Math.abs(c.latitude)<=90&&Math.abs(c.longitude)<=180&&c.accuracy>=0;
export function createGpsSource({native=false,bridge,geolocation}={}) {
 if(!native)return geolocation??null;
 if(!bridge||typeof bridge.postMessage!=='function')return null;
 let next=0,active=null;
 bridge.onmessage=event=>{
  let data;try{data=JSON.parse(event.data)}catch{return}
  if(!active||data?.id!==active.id)return;
  if(data.type==='position'){
   if(valid(data.coords,data.timestamp))active.success({coords:data.coords,timestamp:data.timestamp});
  }else if(data.type==='batch'&&Array.isArray(data.fixes)){
   // Fixes the Android app held while another app was on screen, oldest first.
   const watch=active;
   data.fixes.forEach((fix,i)=>{
    if(active!==watch||!Array.isArray(fix))return;
    const [latitude,longitude,accuracy,timestamp]=fix,coords={latitude,longitude,accuracy};
    if(valid(coords,timestamp))watch.success({coords,timestamp},i<data.fixes.length-1);
   });
  }else if(data.type==='error'&&[1,2,3].includes(data.code)){
   const {error}=active;
   error({code:data.code,message:typeof data.message==='string'?data.message:'GPS unavailable.',terminal:data.terminal===true});
  }
 };
 return {
  watchPosition(success,error){
   if(active)bridge.postMessage('stop:'+active.id);
   next=next%999999999+1;
   const id=next;active={id,success,error};
   bridge.postMessage('start:'+id);
   return id;
  },
  clearWatch(id){if(active?.id===id){active=null;bridge.postMessage('stop:'+id)}}
 };
}
