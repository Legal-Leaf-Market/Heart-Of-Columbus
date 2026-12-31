import test from 'node:test';
import assert from 'node:assert/strict';
import {checkShopAccount,reconcileDriverSource,summarizeNetwork} from '../app/network-operations-core.mjs';

const fixture=()=>({
 report:{merchants:[{merchant_id:'mi-tierra',orders:2,active_orders:0,driver_cents:1525,tip_cents:500,hoc_cents:200,cost_cents:20,off_ledger_orders:1}],costs:[{merchant_id:null,cents:30}]},
 source:{version:2,refundCosts:[],currency:'USD',basis:'earned_not_paid',sources:[
  {sourceRef:'hoc:delivery:a',sourceId:'a',entryDate:'2026-12-29',driverId:'Jake',merchantId:'mi-tierra',driverFeeCents:750,driverTipCents:500,driverEarnedCents:1250,hocEarnedCents:100,inLedger:true,merchantOwesCents:1350,collectedCents:0,refundedBeforeCents:0},
  {sourceRef:'hoc:delivery:b',sourceId:'b',entryDate:'2026-12-29',driverId:'Dad',merchantId:'mi-tierra',driverFeeCents:775,driverTipCents:0,driverEarnedCents:775,hocEarnedCents:100,inLedger:false,merchantOwesCents:null,collectedCents:null,refundedBeforeCents:null}
 ],drivers:[{driver_id:'Jake',orders:1,fee_cents:750,tip_cents:500,earned_cents:1250},{driver_id:'Dad',orders:1,fee_cents:775,tip_cents:0,earned_cents:775}]}
});
test('Crossroads source dimensions reconcile without driver earnings entering HOC margin',()=>{
 const {report,source}=fixture();
 assert.equal(reconcileDriverSource(report,source),source);
 const {totals}=summarizeNetwork(report);
 assert.equal(totals.driver_cents,1525);
 assert.equal(totals.hoc_cents,200);
 assert.equal(totals.contribution_cents,150);
});
test('reject duplicate source identity and non-whole-cent entries',()=>{
 const {report,source}=fixture();
 source.sources.push({...source.sources[0]});
 assert.throws(()=>reconcileDriverSource(report,source),/duplicate/);
 source.sources.pop();source.sources[0].driverFeeCents=750.5;
 assert.throws(()=>reconcileDriverSource(report,source),/Invalid/);
});
test('reject a stale merchant snapshot or inaccurate driver dimension',()=>{
 const {report,source}=fixture();report.merchants[0].hoc_cents=100;
 assert.throws(()=>reconcileDriverSource(report,source),/Merchant earnings changed/);
 report.merchants[0].hoc_cents=200;source.drivers[0].earned_cents=800;
 assert.throws(()=>reconcileDriverSource(report,source),/Driver earnings do not reconcile/);
});
test('a missing tip, an unfunded cent, a tip without a ledger entry or a changed refund is refused',()=>{
 const bad=(change,why)=>{const f=fixture();change(f);assert.throws(()=>reconcileDriverSource(f.report,f.source),why)};
 bad(f=>{f.source.sources[0].driverEarnedCents=750},/do not add up/);bad(f=>{f.source.sources[0].merchantOwesCents=850},/Ledger/);bad(f=>{f.source.drivers[0].tip_cents=0},/do not reconcile/);
 bad(f=>{f.report.merchants[0].tip_cents=0},/Merchant earnings changed/);bad(f=>{Object.assign(f.source.sources[1],{driverTipCents:100,driverEarnedCents:875})},/Ledger/);
 const refund={sourceRef:'hoc:refund:x',merchantId:'mi-tierra',feeCents:100,tipCents:500};bad(f=>f.source.refundCosts.push(refund),/Merchant earnings changed/);
 const f=fixture();f.source.refundCosts.push(refund);f.report.merchants[0].refund_cost_cents=600;reconcileDriverSource(f.report,f.source);assert.equal(summarizeNetwork(f.report).totals.contribution_cents,-450);
 bad(f=>{f.source.refundCosts.push(refund,refund)},/duplicate/);
});
test('do not infer cash settlement, and fail on missing driver summaries',()=>{
 const {report,source}=fixture();source.drivers.pop();
 assert.throws(()=>reconcileDriverSource(report,source),/Missing earnings dimension/);
 source.basis='paid';
 assert.throws(()=>reconcileDriverSource(report,source),/Invalid earnings source/);
});
test('a shop account that does not add up, or is another shop, is never shown',()=>{
 const ok=()=>({merchant:'a',delivered_cents:1650,paid_cents:650,owes_now_cents:1000,not_in_ledger:0,weeks:[{owed_cents:1650}],deliveries:[{driver_fee_cents:1050,tip_cents:500,hoc_fee_cents:100,owed_cents:1650}],payments:[{cents:650,voided:false},{cents:900,voided:true}]});
 assert.equal(checkShopAccount(ok(),'a').owes_now_cents,1000);assert.throws(()=>checkShopAccount(ok(),'b'),/unavailable/);
 for(const bad of [x=>{x.owes_now_cents=999},x=>{x.weeks=[]},x=>{x.payments[1].voided=false},x=>{x.deliveries[0].tip_cents=0}]){const x=ok();bad(x);assert.throws(()=>checkShopAccount(x,'a'),/add up/)}
});
