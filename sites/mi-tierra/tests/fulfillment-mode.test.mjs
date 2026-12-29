import test from 'node:test';import assert from 'node:assert/strict';
import {allocate,changeMode,driverEarning,refundPlan,resolveFulfillment,snapshot} from '../app/fulfillment-mode.mjs';
const quote=(x={})=>({policy:'MERCHANT_HYBRID',quoteId:'q1',merchantId:'shop1',productClass:'ordinary',hocDriverReady:true,merchantYes:null,now:1000,...x}),yes={quoteId:'q1',merchantId:'shop1',expiresAt:2000};
const paid=(mode,x={})=>snapshot({orderId:'o1',merchantId:'shop1',quoteId:'q1',mode,foodCents:3000,taxCents:210,deliveryCents:1050,tipCents:500,platformFeeCents:100,...x}),hoc=paid('HOC_DRIVER'),own=paid('MERCHANT_DRIVER');
const done=(driverMerchantId,x={})=>({orderId:'o1',merchantId:'shop1',status:'completed',driverId:'driver1',driverMerchantId,...x});
const mode=x=>resolveFulfillment(quote(x)).mode;
test('each merchant policy resolves to one driver type before checkout',()=>{
 assert.equal(mode({policy:'HOC_POOL'}),'HOC_DRIVER');assert.equal(mode({policy:'HOC_POOL',merchantYes:yes}),'HOC_DRIVER');
 assert.equal(mode({policy:'MERCHANT_IN_HOUSE',merchantYes:yes}),'MERCHANT_DRIVER');assert.equal(mode({policy:'MERCHANT_IN_HOUSE'}),null);
 assert.equal(mode({merchantYes:yes}),'MERCHANT_DRIVER');assert.equal(mode({}),'HOC_DRIVER');assert.equal(mode({hocDriverReady:false}),null);
});
test('a late, borrowed or copied merchant yes does not count',()=>{for(const x of [{expiresAt:1000},{quoteId:'q2'},{merchantId:'shop2'},{expiresAt:null}])assert.equal(mode({merchantYes:{...yes,...x}}),'HOC_DRIVER')});
test('unclassified or restricted products stop every route',()=>{for(const policy of ['HOC_POOL','MERCHANT_IN_HOUSE','MERCHANT_HYBRID'])for(const productClass of ['restricted','unclassified',undefined])assert.equal(mode({policy,productClass,merchantYes:yes}),null)});
test('HOC driver: fee and tip reach HOC for the driver, platform fee kept apart',()=>assert.deepEqual(allocate(hoc),{applicationFeeCents:1650,hocPlatformCents:100,hocDriverFeeCents:1050,hocDriverTipCents:500,merchantSaleCents:3210,merchantDeliveryCents:0,merchantDriverTipCents:0}));
test('merchant driver: HOC receives only the platform fee, merchant money is named',()=>assert.deepEqual(allocate(own),{applicationFeeCents:100,hocPlatformCents:100,hocDriverFeeCents:0,hocDriverTipCents:0,merchantSaleCents:3210,merchantDeliveryCents:1050,merchantDriverTipCents:500}));
test('customer pays the same total on either route, and a waived platform fee works',()=>{assert.equal(hoc.totalCents,own.totalCents);assert.equal(allocate(paid('MERCHANT_DRIVER',{platformFeeCents:0})).applicationFeeCents,0)});
test('every cent has one owner across many amounts',()=>{for(const m of ['HOC_DRIVER','MERCHANT_DRIVER'])for(const tipCents of [0,1,1234,20000])for(const deliveryCents of [0,600,1500])assert.doesNotThrow(()=>allocate(paid(m,{tipCents,deliveryCents})))});
test('merchant drivers never create HOC driver pay',()=>assert.equal(driverEarning(own,done('shop1')),null));
test('HOC delivery pays once, and a repeat returns the same record',()=>{const e=driverEarning(hoc,done(null));assert.deepEqual(e,{orderId:'o1',driverId:'driver1',feeCents:1050,tipCents:500});assert.equal(driverEarning(hoc,done(null),e),e);assert.throws(()=>driverEarning(hoc,done(null,{driverId:'driver2'}),e),/already/)});
test('wrong driver type, wrong shop and unfinished work are refused',()=>{for(const [s,d] of [[hoc,done('shop1')],[own,done(null)],[own,done('shop2')],[hoc,done(null,{merchantId:'shop2'})],[hoc,done(null,{status:'picked_up'})]])assert.throws(()=>driverEarning(s,d))});
test('tip refund: HOC returns it only when HOC received it',()=>{assert.deepEqual(refundPlan(hoc,'tip'),{customerCents:500,applicationFeeCents:500,merchantBearsCents:0});assert.deepEqual(refundPlan(own,'tip'),{customerCents:500,applicationFeeCents:0,merchantBearsCents:500})});
test('full refund before delivery returns the whole HOC share on both routes',()=>{assert.deepEqual(refundPlan(hoc,'full'),{customerCents:4860,applicationFeeCents:1650,merchantBearsCents:3210});assert.deepEqual(refundPlan(own,'full'),{customerCents:4860,applicationFeeCents:100,merchantBearsCents:4760})});
test('retry after a half finished refund moves only what is missing',()=>{
 assert.deepEqual(refundPlan(hoc,'tip',{customerRefunded:500}),{customerCents:0,applicationFeeCents:500,merchantBearsCents:0});
 for(const [s,fee] of [[hoc,500],[own,0]]){const r=refundPlan(s,'tip',{customerRefunded:500,feeRefunded:fee});assert.deepEqual([r.customerCents,r.applicationFeeCents],[0,0])}
 for(const [s,fee] of [[hoc,1650],[own,100]]){const r=refundPlan(s,'full',{customerRefunded:4860,feeRefunded:fee});assert.deepEqual([r.customerCents,r.applicationFeeCents],[0,0])}
});
test('unclear or undecided refunds stop for a person',()=>{assert.equal(refundPlan(hoc,'full',{delivered:true}).hold,'policy_needed_after_delivery');assert.equal(refundPlan(hoc,'tip',{customerRefunded:300}).hold,'mixed_refunds_need_review');assert.throws(()=>refundPlan(hoc,'full',{customerRefunded:4861}),/more refunded/)});
test('driver type is locked at payment',()=>{assert.equal(changeMode(hoc,'MERCHANT_DRIVER',{paid:false}).action,'new_quote');for(const [s,m] of [[hoc,'MERCHANT_DRIVER'],[own,'HOC_DRIVER']])for(const p of [true,undefined])assert.equal(changeMode(s,m,{paid:p}).action,'hold');assert.equal(changeMode(own,'MERCHANT_DRIVER',{paid:true}).action,'keep');assert.throws(()=>{'use strict';hoc.tipCents=0})});
test('bad records are refused',()=>{for(const x of [{mode:'HYBRID'},{tipCents:-1},{tipCents:1.5},{platformFeeCents:99},{foodCents:0},{merchantId:''}])assert.throws(()=>paid('HOC_DRIVER',x))});
