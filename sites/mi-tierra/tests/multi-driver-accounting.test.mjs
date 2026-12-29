import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileDriverSource,summarizeNetwork} from '../app/network-operations-core.mjs';

const fixture=()=>({
 report:{merchants:[{merchant_id:'mi-tierra',orders:2,active_orders:0,driver_cents:1525,hoc_cents:200,cost_cents:20}],costs:[{merchant_id:null,cents:30}]},
 source:{currency:'USD',basis:'earned_not_paid',sources:[
  {sourceRef:'hoc:delivery:a',sourceId:'a',entryDate:'2026-12-29',driverId:'Jake',merchantId:'mi-tierra',driverEarnedCents:750,hocEarnedCents:100},
  {sourceRef:'hoc:delivery:b',sourceId:'b',entryDate:'2026-12-29',driverId:'Dad',merchantId:'mi-tierra',driverEarnedCents:775,hocEarnedCents:100}
 ],drivers:[{driver_id:'Jake',orders:1,earned_cents:750},{driver_id:'Dad',orders:1,earned_cents:775}]}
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
 source.sources.pop();source.sources[0].driverEarnedCents=750.5;
 assert.throws(()=>reconcileDriverSource(report,source),/Invalid/);
});
test('reject a stale merchant snapshot or inaccurate driver dimension',()=>{
 const {report,source}=fixture();report.merchants[0].hoc_cents=100;
 assert.throws(()=>reconcileDriverSource(report,source),/Merchant earnings changed/);
 report.merchants[0].hoc_cents=200;source.drivers[0].earned_cents=800;
 assert.throws(()=>reconcileDriverSource(report,source),/Driver earnings do not reconcile/);
});
test('do not infer cash settlement, and fail on missing driver summaries',()=>{
 const {report,source}=fixture();source.drivers.pop();
 assert.throws(()=>reconcileDriverSource(report,source),/Missing earnings dimension/);
 source.basis='paid';
 assert.throws(()=>reconcileDriverSource(report,source),/Invalid earnings source/);
});
