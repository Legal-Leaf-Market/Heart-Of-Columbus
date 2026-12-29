import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {handleCourierAssignments} from '../netlify/functions/courier-assignments.mjs';
const driver='00000000-0000-4000-8000-000000000001',source='00000000-0000-4000-8000-000000000003';
const secret='ab'.repeat(32),now=()=>1767000000000;
const settings={HOC_COURIER_BRIDGE_ENABLED:'true',MT_SUPABASE_URL:'https://hoc.example.test',MT_SUPABASE_ANON_KEY:'synthetic',HOC_COURIER_ORIGIN:'https://courier.example.test',HOC_COURIER_BRIDGE_SIGNING_KEY:secret};
const req=(token='synthetic-token',method='GET')=>new Request('https://hoc.example.test/api/courier-assignments?driverId=untrusted',{method,headers:token?{authorization:'Bearer '+token}:{}});
const row={sourceId:source,sourceRef:'private-line:courier:'+source,serviceLine:'confidential_courier',status:'assigned',needBy:null,stopsTotal:2,stopsDone:0};
function options({allowed=true,rows=[row],authStatus=200}={}){
 const calls=[];
 const fetchImpl=async(url,opts)=>{
  calls.push(url);
  if(url.endsWith('/auth/v1/user'))return Response.json({id:driver},{status:authStatus});
  if(url.endsWith('/rpc/mt_is_driver'))return Response.json(allowed);
  assert.equal(url,'https://courier.example.test/functions/v1/hoc-assignment-feed');
  assert.equal(opts.headers.authorization,undefined);assert.equal(opts.headers.apikey,undefined);
  assert.deepEqual(JSON.parse(opts.body),{driverId:driver});
  assert.equal(opts.headers['x-hoc-signature'],createHmac('sha256',Buffer.from(secret,'hex')).update('hoc-assignment-feed:v1\n'+opts.headers['x-hoc-timestamp']+'\n'+driver).digest('hex'));
  return Response.json({assignments:rows});
 };
 return {env:k=>settings[k],now,fetchImpl,calls};
}
test('verified driver, no caller identity or token forwarding, minimal source rows',async()=>{
 const o=options({rows:[{...row,address:'private',notes:'private',track_token:'private'}]});
 const r=await handleCourierAssignments(req(),o);assert.equal(r.status,200);assert.deepEqual(await r.json(),{enabled:true,assignments:[row]});assert.equal(o.calls.length,3);assert.equal(r.headers.get('cache-control'),'no-store');
});
test('deny unauthenticated/non-driver; disabled never contacts either backend',async()=>{
 let o=options({allowed:false});assert.equal((await handleCourierAssignments(req(),o)).status,403);assert.equal(o.calls.length,2);
 o=options({authStatus:401});assert.equal((await handleCourierAssignments(req(),o)).status,401);assert.equal(o.calls.length,1);
 o=options();assert.equal((await handleCourierAssignments(req(null),o)).status,401);assert.equal(o.calls.length,0);
 o=options();o.env=()=>undefined;assert.deepEqual(await (await handleCourierAssignments(req(),o)).json(),{enabled:false,assignments:[]});assert.equal(o.calls.length,0);
});
test('reject duplicate or invalid assignment and non-GET',async()=>{
 for(const rows of [[row,row],[{...row,status:'dispatching'}],[{...row,stopsDone:3}]]){
  const r=await handleCourierAssignments(req(),options({rows}));assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:'Courier assignments unavailable'});
 }
 assert.equal((await handleCourierAssignments(req('t','POST'),options())).status,405);
});
