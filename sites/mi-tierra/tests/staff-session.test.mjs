import test from 'node:test';
import assert from 'node:assert/strict';
import {createStaffSession} from '../app/staff-session.mjs';

function setup(options={}){
 let clock=0,rotation=0,refreshes=0,staff=true,failRefresh=0,denyRefresh=false,rejectOnce=false,hold=null,requests=[],locks=[];
 const reply=(body,status=200)=>new Response(JSON.stringify(body),{status});
 const tokens=()=>({access_token:'access-'+rotation,refresh_token:'refresh-'+rotation,expires_in:3600});
 const api=async(url,opts)=>{
  const path=new URL(url).pathname+new URL(url).search;
  const body=opts.body?JSON.parse(opts.body):null;
  requests.push({path,body,auth:opts.headers.authorization});
  if(path.includes('grant_type=password'))return reply(tokens());
  if(path.includes('grant_type=refresh_token')){
   refreshes++;if(hold)await hold;
   if(denyRefresh)return reply({},400);
   if(failRefresh-->0)return reply({},503);
   assert.equal(body.refresh_token,'refresh-'+rotation);
   rotation++;return reply(tokens());
  }
  if(path.includes('mt_is_staff')||path.includes('mt_is_driver'))return reply(staff);
  if(path.includes('logout'))return reply({});
  if(rejectOnce){rejectOnce=false;return reply({},401)}
  assert.equal(opts.headers.authorization,'Bearer access-'+rotation);
  return reply([{status:'new'}]);
 };
 const session=createStaffSession({supabaseUrl:'https://example.test',anonKey:'public-test',fetchImpl:api,now:()=>clock,onLock:m=>locks.push(m),...options});
 return {session,requests,locks,advance:ms=>clock+=ms,refreshes:()=>refreshes,failOnce:()=>failRefresh=1,deny:()=>denyRefresh=true,removeStaff:()=>staff=false,rejectOnce:()=>rejectOnce=true,hold:p=>hold=p};
}
const queue='/rest/v1/mi_tierra_catering';
const signIn=t=>t.session.signIn('test@example.test','not-real');
test('initial sign-in verifies staff; ordinary polling avoids unnecessary renewal',async()=>{
 const t=setup();await signIn(t);await t.session.request(queue);
 assert.equal(t.refreshes(),0);assert.equal(t.requests.filter(r=>r.path.includes('mt_is_staff')).length,1);
});
test('all-day polling renews proactively and rotates the refresh token across multiple hours',async()=>{
 const t=setup();await signIn(t);
 for(let i=0;i<8;i++){t.advance(3_550_000);assert.deepEqual(await t.session.request(queue),[{status:'new'}]);}
 assert.equal(t.refreshes(),8);assert.equal(t.requests.filter(r=>r.path.includes('mt_is_staff')).length,9);
});
test('parallel polling and staff mutations share one refresh request',async()=>{
 const t=setup();await signIn(t);t.advance(3_550_000);
 await Promise.all([t.session.request(queue),t.session.request('/rest/v1/rpc/mt_catering_status',{method:'POST',body:'{}'}),t.session.renew()]);
 assert.equal(t.refreshes(),1);
});
test('expired token rejected by API renews and retries exactly once',async()=>{
 const t=setup();await signIn(t);t.rejectOnce();
 await t.session.request(queue);assert.equal(t.refreshes(),1);
 assert.equal(t.requests.filter(r=>r.path===queue).length,2);
});
test('temporary renewal failure backs off and resumes without a new password',async()=>{
 const t=setup();await signIn(t);t.advance(3_550_000);t.failOnce();
 await assert.rejects(t.session.request(queue));await assert.rejects(t.session.request(queue));
 assert.equal(t.refreshes(),1);assert.equal(t.session.active,true);
 t.advance(13_000);await t.session.request(queue);assert.equal(t.refreshes(),2);
});
test('revoked refresh token locks the tablet and clears local session',async()=>{
 const t=setup();await signIn(t);t.advance(3_550_000);t.deny();
 await assert.rejects(t.session.request(queue));assert.equal(t.session.active,false);assert.equal(t.locks.length,1);
});
test('staff permission is rechecked after renewal; removed staff lock immediately',async()=>{
 const t=setup();await signIn(t);t.advance(3_550_000);t.removeStaff();
 await assert.rejects(t.session.request(queue));assert.equal(t.session.active,false);assert.equal(t.locks.length,1);
});
test('sign-out discards session and in-flight refresh cannot restore it',async()=>{
 const t=setup();await signIn(t);t.advance(3_550_000);let resolve;t.hold(new Promise(r=>resolve=r));
 const pending=t.session.request(queue);t.session.signOut();resolve();
 await assert.rejects(pending);assert.equal(t.session.active,false);await assert.rejects(t.session.request(queue));
 assert.equal(t.requests.filter(r=>r.path.includes('logout')).length,1);
});
test('manual refresh invokes the same verified token rotation path',async()=>{
 const t=setup();await signIn(t);await t.session.renew();await t.session.request(queue);
 assert.equal(t.refreshes(),1);assert.equal(t.requests.filter(r=>r.path.includes('mt_is_staff')).length,2);
});

test('first live automatic check validates rotation within twenty seconds, then resumes normal expiry schedule',async()=>{
 const t=setup({initialRenewAfterMs:20_000});await signIn(t);assert.equal(t.session.lastRenewedAt,null);
 t.advance(19_000);await t.session.request(queue);assert.equal(t.refreshes(),0);
 t.advance(1_000);await t.session.request(queue);assert.equal(t.refreshes(),1);assert.equal(t.session.lastRenewedAt,20_000);
 t.advance(21_000);await t.session.request(queue);assert.equal(t.refreshes(),1);
 t.advance(3_519_000);await t.session.request(queue);assert.equal(t.refreshes(),2);
 t.session.signOut();assert.equal(t.session.lastRenewedAt,null);
});

test('driver verifies the separate approved driver role, never the restaurant staff role',async()=>{const t=setup({role:'driver'});await signIn(t);await t.session.renew();assert.equal(t.requests.filter(x=>x.path.includes('mt_is_driver')).length,2);assert.equal(t.requests.filter(x=>x.path.includes('mt_is_staff')).length,0)});
test('a remembered sign-in resumes, rechecks access and hands over every new token',async()=>{
 const kept=[],t=setup({role:'driver',onRefreshToken:x=>kept.push(x)});
 await signIn(t);assert.deepEqual(kept,['refresh-0']);await t.session.renew();assert.deepEqual(kept,['refresh-0','refresh-1']);
 const generation=t.session.generation;assert.equal(await t.session.resume('refresh-1'),true);
 assert.equal(kept.at(-1),'refresh-2');assert.ok(t.session.generation>generation);assert.equal(t.requests.at(-1).path,'/rest/v1/rpc/mt_is_driver');
 await t.session.request(queue);
});
test('a rejected or removed sign-in cannot be resumed; an outage can be retried',async()=>{
 const a=setup({role:'driver'});a.failOnce();await assert.rejects(a.session.resume('refresh-0'));assert.equal(a.locks.length,0);assert.equal(a.session.active,false);assert.equal(await a.session.resume('refresh-0'),true);
 const b=setup({role:'driver'});b.deny();await assert.rejects(b.session.resume('refresh-0'));assert.equal(b.locks.length,1);assert.equal(b.session.active,false);
 const c=setup({role:'driver'});c.removeStaff();await assert.rejects(c.session.resume('refresh-0'));assert.equal(c.locks.length,1);await assert.rejects(c.session.request(queue));
});
