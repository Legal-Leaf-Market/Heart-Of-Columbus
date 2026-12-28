export const PICKUP_ADDRESS='Mi Tierra, 1461 Central Ave, Columbus, IN 47201';
export const deliveryAddress=d=>[d.address,d.city,'IN',d.zip].join(', ');
export function navigationUrl(destination,waypoints=[]){
 const p=new URLSearchParams({api:'1',destination,travelmode:'driving',dir_action:'navigate'});
 if(waypoints.length)p.set('waypoints',waypoints.join('|'));
 // Google Maps supplies the current device location; never send our sampled GPS coordinates.
 return 'https://www.google.com/maps/dir/?'+p;
}
export function tripStage(d){if(d.status==='assigned')return d.driver_accepted?'pickup':'offer';if(d.status==='picked_up')return 'dropoff';if(d.status==='failed')return 'return';return 'closed'}
export function tripNavigation(d,pickupAddress=PICKUP_ADDRESS){const stage=tripStage(d);return stage==='pickup'||stage==='return'?navigationUrl(pickupAddress):stage==='dropoff'?navigationUrl(deliveryAddress(d)):null}
const rad=x=>x*Math.PI/180;
export function distanceMeters(a,b){
 const dlat=rad(b.lat-a.lat),dlon=rad(b.lon-a.lon),x=Math.sin(dlat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dlon/2)**2;
 return 6371000*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,x))));
}
export function samplePosition(state,position){
 const c=position.coords,point={lat:c.latitude,lon:c.longitude,accuracy:c.accuracy,time:position.timestamp};
 if(![point.lat,point.lon,point.accuracy,point.time].every(Number.isFinite)||Math.abs(point.lat)>90||Math.abs(point.lon)>180||point.accuracy<0||point.accuracy>35)return {...state,quality:'weak'};
 if(!state.anchor)return {...state,anchor:point,lastSeen:point.time,quality:'good'};
 const dt=(point.time-state.anchor.time)/1000;if(point.time<=(state.lastSeen??state.anchor.time))return state;
 if((point.time-(state.lastSeen??state.anchor.time))/1000>45)return {...state,anchor:point,lastSeen:point.time,gaps:state.gaps+1,quality:'gap'};
 const meters=distanceMeters(state.anchor,point);
 if(meters/dt>45)return {...state,anchor:point,lastSeen:point.time,gaps:state.gaps+1,quality:'gap'};
 // Do not count stationary drift; retain the anchor while small movements accumulate.
 if(meters<Math.max(10,(point.accuracy+state.anchor.accuracy)/2))return {...state,lastSeen:point.time,quality:'good'};
 return {...state,anchor:point,lastSeen:point.time,meters:state.meters+meters,quality:'good'};
}
export const newGpsState=()=>({anchor:null,lastSeen:null,meters:0,gaps:0,quality:'waiting'});
export const pauseGps=state=>({...state,anchor:null,lastSeen:null,gaps:state.gaps+1,quality:'gap'});
export const gpsTenths=state=>Math.round(state.meters/160.9344);
