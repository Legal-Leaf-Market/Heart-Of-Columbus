import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeNetwork,centsFromInput,columbusToday} from '../app/network-operations-core.mjs';
import {createStaffSession} from '../app/staff-session.mjs';
test('network totals use HOC fees, not restaurant food revenue or driver compensation',()=>{
 const result=summarizeNetwork({merchants:[
  {merchant_id:'mi-tierra',orders:2,active_orders:1,driver_cents:1500,hoc_cents:200,cost_cents:40},
  {merchant_id:'cookie-paradise',orders:3,active_orders:2,driver_cents:2500,hoc_cents:300,cost_cents:90},
  {merchant_id:'apna-kitchen',orders:0,active_orders:0,driver_cents:0,hoc_cents:0,cost_cents:0}
 ],costs:[{merchant_id:null,cents:250},{merchant_id:'mi-tierra',cents:40},{merchant_id:'cookie-paradise',cents:90}]});
 assert.deepEqual(result.totals,{orders:5,active_orders:3,driver_cents:4000,tip_cents:0,hoc_cents:500,refund_cost_cents:0,direct_cost_cents:130,shared_cost_cents:250,unclassified_cost_cents:0,contribution_cents:120});
 assert.equal(result.merchants[1].contribution_cents,210);
 assert.equal(result.merchants[2].contribution_cents,0);
});
test('refunds HOC covered lower the contribution, test costs do not, and unmarked costs make it unknown',()=>{
 const m=x=>({merchant_id:'a',orders:1,active_orders:0,driver_cents:1050,tip_cents:500,hoc_cents:100,cost_cents:0,...x}),t=(x,costs=[])=>summarizeNetwork({merchants:[m(x)],costs}).totals;
 assert.equal(t({refund_cost_cents:1150}).contribution_cents,-1050);assert.equal(t({},[{merchant_id:null,cents:900,mode:'test'}]).contribution_cents,100);
 assert.equal(t({},[{merchant_id:null,cents:1,mode:'unclassified'}]).contribution_cents,null);assert.equal(t({unclassified_cost_cents:1}).contribution_cents,null);
});
test('negative contribution is not hidden and empty network does not invent revenue',()=>{
 assert.equal(summarizeNetwork({merchants:[],costs:[{merchant_id:null,cents:300}]}).totals.contribution_cents,-300);
});
test('cost conversion uses exact cents and rejects invalid or out-of-bounds amounts',()=>{
 for(const [input,expected] of [['1',100],['1.01',101],['0.01',1],['1000000',100000000]])assert.equal(centsFromInput(input),expected);
 for(const input of ['','0','-1','1.001','1e3','1000000.01','NaN',' 1'])assert.throws(()=>centsFromInput(input));
});
test('report date is the Columbus local day, not UTC or device timezone',()=>{
 assert.equal(columbusToday(new Date('2026-12-29T03:00:00Z')),'2026-12-28');
});
test('network operator session requires the dedicated role, not merchant or driver access',async()=>{
 const calls=[];let allow=false;
 const s=createStaffSession({supabaseUrl:'https://example.test',anonKey:'test',role:'network-operator',fetchImpl:async(url,opts)=>{
  calls.push(url);if(url.includes('/auth/v1/token'))return Response.json({access_token:'test',refresh_token:'test',expires_in:3600});
  if(url.endsWith('/hoc_is_network_operator'))return Response.json(allow);
  throw Error('unexpected RPC');
 }});
 await assert.rejects(s.signIn('test@example.test','test'));assert.equal(s.active,false);
 allow=true;await s.signIn('test@example.test','test');assert.equal(s.active,true);
 assert.equal(calls.filter(u=>u.endsWith('/hoc_is_network_operator')).length,2);
 assert.ok(!calls.some(u=>u.includes('mt_is_staff')||u.includes('mt_is_driver')||u.includes('hoc_staff_for')));
});
