import test from 'node:test';
import assert from 'node:assert/strict';
import {runSandboxContract} from '../scripts/square-sandbox-contract.mjs';
const money=amount=>({amount,currency:'USD'});
const now=()=>Date.parse('2026-12-30T12:00:01Z');
const uuid=()=> 'abcdef12-3456-7890-abcd-ef1234567890';
const location={id:'LTEST',merchant_id:'MTEST',country:'US',currency:'USD',status:'ACTIVE'};
function emulator({locationOverride,wrongTotal=false}={}){
 const calls=[];let order,payment;
 const fetchImpl=async(url,opt)=>{
  assert.equal(new URL(url).origin,'https://connect.squareupsandbox.com');
  assert.equal(opt.redirect,'error');
  assert.equal(opt.headers['Square-Version'],'2026-12-16');
  const path=new URL(url).pathname;calls.push([opt.method,path]);
  const json=opt.body?JSON.parse(opt.body):undefined;
  if(path==='/v2/locations/LTEST')return Response.json({location:locationOverride??location});
  if(opt.method==='POST'&&path==='/v2/orders'){
   assert.equal(json.order.reference_id,'HOC-ABCDEF123456');
   assert.deepEqual(json.order.line_items.map(l=>l.base_price_money.amount),[2000,600,100,200]);
   order={id:'OTEST',location_id:'LTEST',reference_id:json.order.reference_id,state:'OPEN',total_money:money(wrongTotal?2901:2900),total_tax_money:money(0),total_discount_money:money(0),line_items:json.order.line_items.map((l,i)=>({...l,uid:'L'+i,gross_sales_money:l.base_price_money,total_tax_money:money(0),total_discount_money:money(0),total_money:l.base_price_money}))};
   return Response.json({order});
  }
  if(opt.method==='POST'&&path==='/v2/payments'){
   assert.equal(json.source_id,'cnon:card-nonce-ok');assert.equal(json.order_id,'OTEST');assert.equal(json.amount_money.amount,2900);
   payment={id:'PTEST',order_id:'OTEST',location_id:'LTEST',status:'COMPLETED',source_type:'CARD',amount_money:money(2900),total_money:money(2900),card_details:{status:'CAPTURED',card_payment_timeline:{captured_at:new Date(now()).toISOString()}}};
   order.state='COMPLETED';order.tenders=[{payment_id:'PTEST',location_id:'LTEST',type:'CARD',amount_money:money(2900)}];return Response.json({payment});
  }
  if(opt.method==='GET'&&path==='/v2/payments/PTEST')return Response.json({payment});
  if(opt.method==='GET'&&path==='/v2/orders/OTEST')return Response.json({order});
  if(opt.method==='POST'&&path==='/v2/refunds'){
   assert.equal(json.payment_id,'PTEST');assert.equal(json.amount_money.amount,100);
   payment.refunded_money=money(100);payment.refund_ids=['RTEST'];return Response.json({refund:{payment_id:'PTEST',amount_money:money(100),status:'PENDING'}});
  }
  throw Error('unexpected request');
 };
 return {fetchImpl,calls};
}
const args={token:'fake-test-token-not-a-secret',merchantId:'MTEST',locationId:'LTEST',now,uuid};
test('explicit contract runner checks receipt, mismatch and refund with independent GETs',async()=>{
 const {fetchImpl,calls}=emulator();const x=await runSandboxContract({...args,fetchImpl});assert.deepEqual(x,{receipt:'PASS',alteredQuote:'PASS',refund:'PASS',totalCents:2900,refundCents:100,dispatchAllowed:false});
 assert.deepEqual(calls.filter(([method])=>method==='POST').map(([,path])=>path),['/v2/orders','/v2/payments','/v2/refunds']);assert.equal(calls.filter(([method])=>method==='GET').length,10);
});
test('mismatched seller fails before any fixture writes',async()=>{const {fetchImpl,calls}=emulator({locationOverride:{...location,merchant_id:'OTHER'}});await assert.rejects(runSandboxContract({...args,fetchImpl}),/location_mismatch/);assert.equal(calls.length,1);});
test('wrong Square order amount prevents payment creation',async()=>{const {fetchImpl,calls}=emulator({wrongTotal:true});await assert.rejects(runSandboxContract({...args,fetchImpl}),/order_mismatch/);assert.deepEqual(calls.map(([m,p])=>[m,p]),[['GET','/v2/locations/LTEST'],['POST','/v2/orders']]);});
test('missing config and unsafe location fail without networking',async()=>{for(const x of [{token:''},{locationId:'../wrong'}])await assert.rejects(runSandboxContract({...args,...x,fetchImpl:()=>assert.fail('network called')}),/configuration/);});
