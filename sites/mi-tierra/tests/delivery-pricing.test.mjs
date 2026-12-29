import test from 'node:test';import assert from 'node:assert/strict';
import {driverFeeCents,priceDelivery,scheduledConfirmed,scheduledProblem,tipCents} from '../app/delivery-pricing.mjs';
import {drivingMeters} from '../netlify/lib/hoc-route.mjs';import {splitFeeRefund} from '../netlify/lib/hoc-pay.mjs';
test('approved delivery prices at the limits, in whole cents',()=>{
 for(const [m,c] of [[0,600],[3218,600],[3219,600],[4023,682],[7644,1050],[12069,1500],[12070,1500],[12071,2000],[16093,2000]])assert.equal(driverFeeCents(m),c,String(m));
 // Against the plain formula with exact miles, for every meter on the slope.
 for(let m=3218;m<=12070;m++)assert.ok(Math.abs(driverFeeCents(m)-Math.max(600,600+900*(m/1609.344-2)/5.5))<=.5000001,String(m));
 for(const m of [-1,1.5,'5',null,undefined,NaN,16094])assert.equal(driverFeeCents(m),null);
 assert.deepEqual(priceDelivery(16094),{ok:false,reason:'too_far'});assert.deepEqual(priceDelivery(null),{ok:false,reason:'distance'});assert.equal(priceDelivery(12070).tier,'on_demand');assert.equal(priceDelivery(12071).tier,'scheduled');
});
test('scheduled rules use Columbus time in winter and summer',()=>{
 const at=s=>Date.parse(s),p=(pickup,now,subtotalCents=5000)=>scheduledProblem({subtotalCents,pickup:at(pickup),now:at(now)});
 assert.equal(p('2027-01-05T15:00-05:00','2027-01-05T10:00-05:00',4999),'minimum');assert.equal(p('2027-01-05T11:59:59-05:00','2027-01-05T10:00-05:00'),'notice');assert.equal(p('2027-01-05T10:00-05:00','2027-01-05T08:00-05:00'),null);
 assert.equal(p('2027-01-05T11:29:59-05:00','2027-01-05T08:00-05:00'),null);assert.equal(p('2027-01-05T11:30-05:00','2027-01-05T08:00-05:00'),'peak');assert.equal(p('2027-01-05T12:59:59-05:00','2027-01-05T08:00-05:00'),'peak');assert.equal(p('2027-01-05T13:00-05:00','2027-01-05T08:00-05:00'),null);
 assert.equal(p('2027-07-05T16:00Z','2027-07-05T08:00Z'),'peak');assert.equal(p('x','2027-01-05T08:00Z'),'invalid');
 const pickup=at('2027-01-05T15:00-05:00');assert.equal(scheduledConfirmed({pickup,confirmedAt:pickup-3600000}),true);assert.equal(scheduledConfirmed({pickup,confirmedAt:pickup-3599999}),false);assert.equal(scheduledConfirmed({pickup}),false);
});
test('tip is optional, plain dollars and cents, never guessed',()=>{for(const [v,c] of [['',0],[' ',0],['5',500],['$5.5',550],['0.07',7],['200',20000],['200.01',null],['-1',null],['1e2',null],['5.555',null],['five',null]])assert.equal(tipCents(v),c,v)});
test('fee refunds come out of delivery fees before the tip unless labeled as tip',()=>{const a={fee_cents:850,tip_cents:500};
 for(const [r,l,f,t] of [[0,0,0,0],[500,500,0,500],[500,0,500,0],[900,0,850,50],[1350,500,850,500],[1000,500,500,500],[300,500,0,300]])assert.deepEqual(splitFeeRefund(a,r,l),{feeRefundedCents:f,tipRefundedCents:t})});
test('distance fails closed',async()=>{const to={address:'12 Fictional Street',city:'Columbus',state:'IN',zip:'47201'},run=(reply,key='k')=>drivingMeters({key,origin:'Shop',to,fetchImpl:async(u,o)=>{assert.equal(JSON.parse(o.body).travelMode,'DRIVE');return reply()}});
 assert.equal(await run(()=>Response.json({routes:[{distanceMeters:5000}]})),5000);for(const bad of [()=>Response.json({}),()=>Response.json({routes:[{distanceMeters:5000.5}]}),()=>Response.json({routes:[{distanceMeters:5000}],geocodingResults:{destination:{partialMatch:true}}}),()=>new Response('x',{status:500}),()=>{throw Error('down')}])assert.equal(await run(bad),null);
 assert.equal(await run(()=>assert.fail(),''),null)});
