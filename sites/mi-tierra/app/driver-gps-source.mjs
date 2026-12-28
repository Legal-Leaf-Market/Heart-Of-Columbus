// Android uses a restricted, main-frame WebMessage listener; web keeps standard geolocation.
export function createGpsSource({native=false,bridge,geolocation}={}) {
 if(!native)return geolocation??null;
 if(!bridge||typeof bridge.postMessage!=='function')return null;
 let next=0,active=null;
 bridge.onmessage=event=>{
  let data;try{data=JSON.parse(event.data)}catch{return}
  if(!active||data?.id!==active.id)return;
  if(data.type==='position'){
   const c=data.coords;
   if(c&&[c.latitude,c.longitude,c.accuracy,data.timestamp].every(Number.isFinite)&&Math.abs(c.latitude)<=90&&Math.abs(c.longitude)<=180&&c.accuracy>=0)
    active.success({coords:c,timestamp:data.timestamp});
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
