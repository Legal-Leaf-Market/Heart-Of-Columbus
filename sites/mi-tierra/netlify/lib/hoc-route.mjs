// Driving distance from the route service, never a radius and never a number from the browser.
// Returns whole meters, or null when the distance cannot be trusted.
export async function drivingMeters({key,fetchImpl=fetch,origin,to}){
 if(!key||!origin)return null;
 try{
  const r=await fetchImpl('https://routes.googleapis.com/directions/v2:computeRoutes',{method:'POST',headers:{'content-type':'application/json','x-goog-api-key':key,'x-goog-fieldmask':'routes.distanceMeters,geocodingResults'},
   body:JSON.stringify({origin:{address:origin},destination:{address:`${to.address}, ${to.city}, ${to.state} ${to.zip}, USA`},travelMode:'DRIVE',routingPreference:'TRAFFIC_UNAWARE'}),signal:AbortSignal.timeout(10000)});
  if(!r.ok)return null;
  const x=await r.json(),m=x.routes?.[0]?.distanceMeters,g=x.geocodingResults;
  // A guessed address would give a confident price for the wrong place.
  if(g?.origin?.partialMatch||g?.destination?.partialMatch)return null;
  return Number.isSafeInteger(m)&&m>=0?m:null;
 }catch{return null}
}
