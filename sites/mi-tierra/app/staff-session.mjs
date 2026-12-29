// Tab-local, rotating Supabase Auth session. This file never persists tokens or passwords.
// Only the Android driver app passes onRefreshToken, to keep its encrypted copy current.
export class StaffSessionError extends Error {
 constructor(message,terminal=false){super(message);this.name='StaffSessionError';this.terminal=terminal;}
}
export function createStaffSession({supabaseUrl,anonKey,fetchImpl=fetch,now=Date.now,onLock=()=>{},onRefreshToken=()=>{},renewAheadMs=60_000,retryMs=12_000,initialRenewAfterMs=null,role="staff",merchant=null}){
 let pair=null,verified=false,flight=null,generation=0,retryAt=0,renewAt=0,lastRenewedAt=null,pendingRenewalAt=null;
 const fail=(message,terminal=false)=>new StaffSessionError(message,terminal);
 const headers=token=>({apikey:anonKey,'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})});
 async function send(path,{token,method='POST',body}={}){
  return fetchImpl(supabaseUrl+path,{method,headers:headers(token),...(body===undefined?{}:{body}),cache:'no-store',signal:AbortSignal.timeout(15_000)});
 }
 function clear(message){
  generation++;pair=null;verified=false;flight=null;retryAt=0;renewAt=0;lastRenewedAt=null;pendingRenewalAt=null;
  if(message)onLock(message);
 }
 function assertCurrent(g){if(g!==generation)throw fail('Staff session changed.',true)}
 function lock(g,message){assertCurrent(g);clear(message);throw fail(message,true)}
 function accept(x,g,initial=false){
  assertCurrent(g);
  const seconds=Number(x?.expires_in);
  if(typeof x?.access_token!=='string'||!x.access_token||typeof x.refresh_token!=='string'||!x.refresh_token||!Number.isFinite(seconds)||seconds<=0)lock(g,'Staff session expired. Please sign in again.');
  pair={access:x.access_token,refresh:x.refresh_token,expires:now()+seconds*1000};verified=false;
  renewAt=pair.expires-renewAheadMs;
  if(initial&&Number.isFinite(initialRenewAfterMs)&&initialRenewAfterMs>=0)renewAt=Math.min(renewAt,now()+initialRenewAfterMs);
  if(!initial){pendingRenewalAt=now();onRefreshToken(pair.refresh);}
 }
 async function verify(g){
  const r=await send('/rest/v1/rpc/'+(role==='driver'?'mt_is_driver':role==='merchant'?'hoc_staff_for':role==='network-operator'?'hoc_is_network_operator':role==='customer'?'hoc_pay_is_customer':'mt_is_staff'),{token:pair.access,body:role==='merchant'?JSON.stringify({p_merchant:merchant}):'{}'});assertCurrent(g);
  if(r.status===401||r.status===403)lock(g,'Staff session expired or access removed. Please sign in again.');
  if(!r.ok)throw fail('Staff verification temporarily unavailable.');
  const allowed=await r.json();assertCurrent(g);
  if(allowed!==true)lock(g,'Staff access removed. Please sign in again.');
  verified=true;retryAt=0;
  if(pendingRenewalAt!==null){lastRenewedAt=pendingRenewalAt;pendingRenewalAt=null;}
 }
 async function signIn(email,password){
  clear();const g=generation;
  try{
   const r=await send('/auth/v1/token?grant_type=password',{body:JSON.stringify({email,password})});assertCurrent(g);
   if(!r.ok)throw fail('Sign-in failed.');
   accept(await r.json(),g,true);await verify(g);onRefreshToken(pair.refresh);return true;
  }catch(e){if(g===generation)clear();throw e}
 }
 // Continue an earlier sign-in. Access is checked again before anything loads.
 async function resume(refresh){
  clear();const g=generation;pair={access:'',refresh,expires:0};
  try{await ensure(true);return true}catch(e){if(g===generation)clear();throw e}
 }
 async function ensure(force=false){
  if(!pair)throw fail('Please sign in.',true);
  if(flight)return flight;
  if(!force&&verified&&now()<renewAt)return pair.access;
  if(now()<retryAt)throw fail('Reconnecting to staff session.');
  const g=generation;
  const task=(async()=>{
   try{
    if(force||now()>=renewAt){
     const r=await send('/auth/v1/token?grant_type=refresh_token',{body:JSON.stringify({refresh_token:pair.refresh})});assertCurrent(g);
     if([400,401,403,404,422].includes(r.status))lock(g,'Staff session expired. Please sign in again.');
     if(!r.ok)throw fail('Session renewal temporarily unavailable.');
     accept(await r.json(),g);
    }
    if(!verified)await verify(g);
    assertCurrent(g);return pair.access;
   }catch(e){
    if(g===generation){retryAt=now()+retryMs;}
    throw e;
   }
  })();
  flight=task;
  try{return await task}finally{if(flight===task)flight=null;}
 }
 async function request(path,options={}){
  const g=generation;
  let token=await ensure();assertCurrent(g);
  const call=t=>send(path,{token:t,method:options.method||'GET',body:options.body});
  let r=await call(token);assertCurrent(g);
  if(r.status===401){
   // A concurrent request may already have renewed this token.
   token=await ensure(pair?.access===token);assertCurrent(g);
   r=await call(token);assertCurrent(g);
  }
  if(r.status===401||r.status===403)lock(g,'Staff session expired or access removed. Please sign in again.');
  if(!r.ok)throw fail('Staff request temporarily unavailable.');
  const value=await r.json();assertCurrent(g);return value;
 }
 async function merchantIntake(payload){
  if(role!=='merchant')throw fail('Merchant sign-in required.');
  const g=generation,token=await ensure();assertCurrent(g);
  const r=await fetchImpl('/api/merchant-delivery',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({...payload,merchant}),cache:'no-store',signal:AbortSignal.timeout(20000)});
  assertCurrent(g);if(r.status===401||r.status===403)lock(g,'Merchant session expired or access removed.');const value=await r.json();assertCurrent(g);if(!r.ok)throw fail(value.error||'Delivery request failed.');return value;
 }
 // Customer payment steps. Errors keep the server's fixed wording and its kind.
 async function payRequest(payload){
  if(role!=='customer')throw fail('Customer sign-in required.');
  const g=generation,token=await ensure();assertCurrent(g);
  const r=await fetchImpl('/api/hoc-pay',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(payload),cache:'no-store',signal:AbortSignal.timeout(60000)});
  assertCurrent(g);if(r.status===401)lock(g,'Please sign in again.');const value=await r.json();assertCurrent(g);if(!r.ok)throw Object.assign(fail(value.error||'Payment request failed.'),{kind:value.kind});return value;
 }
 function signOut(){
  const access=pair?.access;clear();
  // Local-device logout only; discard memory immediately, even offline.
  if(access)void send('/auth/v1/logout?scope=local',{token:access}).catch(()=>{});
 }
 return {signIn,resume,request,merchantIntake,payRequest,signOut,renew:()=>ensure(true).then(()=>true),get active(){return !!pair},get generation(){return generation},get lastRenewedAt(){return lastRenewedAt}};
}
