// Disposable database only, called by run.sh. One merchant is paid through its own pretend Shopify.
// The real tablet endpoint, the real notice endpoint and the real database rules, HOC Pay switched
// off. Every person, order and signature is invented.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {handleMerchantDelivery} from '../../netlify/functions/merchant-delivery.mjs';
import {handleMerchantPaid} from '../../netlify/functions/merchant-paid.mjs';
import {shopifySimulator} from '../fixtures/shopify-simulator.mjs';
const [cmd,...base]=process.argv.slice(2),flags=[...base,'-v','ON_ERROR_STOP=1','-qAt'];
const sql=text=>{const r=spawnSync(cmd,flags,{input:text,encoding:'utf8'});if(r.status)throw new Error(r.stderr.trim());return r.stdout.trim()};
const sqlAsync=text=>new Promise((ok,no)=>{const p=spawn(cmd,flags);let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);p.on('close',c=>c?no(new Error(err.trim())):ok(out.trim()));p.stdin.end(text)});
const lit=v=>v===null||v===undefined?'null':typeof v==='number'||typeof v==='boolean'?String(v):`'${(typeof v==='object'?JSON.stringify(v):String(v)).replaceAll("'","''")}'`;
const line=(role,who,name,args)=>`set request.jwt.claim.sub='${who||''}';set role ${role};select to_jsonb(public.${name}(${Object.entries(args).map(([k,v])=>`${k}=>${lit(v)}`).join(',')}));`;
const as=(who,name,args={})=>{const out=sql(line('authenticated',who,name,args));return out?JSON.parse(out):null};
const proof=async(name,fn)=>{try{await fn();console.log('PASS paid proof: '+name)}catch(e){console.log('FAIL paid proof: '+name);throw e}};
let n=0;const uuid=()=>`a1000000-0000-4000-8000-${String(++n).padStart(12,'0')}`;
const [cookie,apna,driver,other,operator]=Array.from({length:5},uuid),SHOP='cookie-paradise',secret='pretend-signing-secret-only',shop='cookie-test.myshopify.com';
sql(`update mt_private.hoc_pay_gate set sandbox_enabled=false;update mt_private.driver_presence set available=false;
insert into auth.users values('${cookie}','proof-cookie@example.test',now()),('${apna}','proof-apna@example.test',now()),('${driver}','proof-d1@example.test',now()),('${other}','proof-d2@example.test',now()),('${operator}','proof-operator@example.test',now());
insert into mt_private.driver_invited(email) values('proof-d1@example.test'),('proof-d2@example.test');insert into mt_private.hoc_network_operators values('${operator}');
insert into mt_private.hoc_merchant_staff values('${SHOP}','${cookie}'),('apna-kitchen','${apna}');
update mt_private.hoc_merchants set intake_enabled=false;update mt_private.hoc_merchants set intake_enabled=true,pickup_address='Synthetic pickup '||slug where slug in ('${SHOP}','apna-kitchen');`);
const env={MT_SUPABASE_URL:'https://records.example.test',MT_SUPABASE_ANON_KEY:'anon',MT_SUPABASE_SERVICE_KEY:'service',MT_GOOGLE_ROUTES_KEY:'simulated',HOC_EXTERNAL_INTAKE_ENABLED:'true',MT_DELIVERY_PAYMENT_READY:'true',HOC_PAID_NOTICE_ENABLED:'true',HOC_PAID_NOTICE_SECRET:secret,HOC_PAID_NOTICE_SHOP:shop,HOC_PAID_NOTICE_MERCHANT:SHOP};
let meters=7644,actor=cookie;
const net=async(url,o)=>{const u=new URL(url);if(u.host==='routes.googleapis.com')return Response.json({routes:[{distanceMeters:meters}]});assert.equal(u.origin,env.MT_SUPABASE_URL,'no other address is ever called');
 if(u.pathname==='/auth/v1/user')return Response.json({id:actor,email_confirmed_at:'2026-01-01'});
 const name=u.pathname.split('/').pop(),role=['hoc_external_request','hoc_merchant_notice'].includes(name)?'service_role':'authenticated';
 try{return Response.json(JSON.parse(await sqlAsync(line(role,role==='service_role'?'':actor,name,JSON.parse(o.body)))))}catch{return Response.json({},{status:400})}};
const store=shopifySimulator({secret,shop}),notice=async req=>{const r=await handleMerchantPaid(req,{env:k=>env[k],fetchImpl:net});return {status:r.status,...await r.json()}};
const tablet=async body=>{const r=await handleMerchantDelivery(new Request('https://hoc.example.test/api/merchant-delivery',{method:'POST',headers:{origin:'https://hoc.example.test','content-type':'application/json',authorization:'Bearer staff'},body:JSON.stringify({merchant:SHOP,deliveryAddress:'12 Fictional Street',deliveryCity:'Columbus',deliveryZip:'47201',...body})}),{env:k=>env[k],fetchImpl:net});return {status:r.status,...await r.json()}};
const amounts={subtotalCents:2700,discountCents:300,taxCents:189,tipCents:500};let refs=0;
const request=(x={})=>{const a={...amounts,...x};return {action:'submit',externalRef:'DRAFT-'+(++refs),requestId:uuid(),customerName:'Sample Guest',customerPhone:'+18125550188',pickupTime:new Date(Date.now()+36e5).toISOString(),confirmedDeliveryFeeCents:1150,confirmedTotalCents:a.subtotalCents+a.taxCents+a.tipCents+1150,...a}};
const lock=id=>JSON.parse(sql(`select to_jsonb(k) from mt_private.hoc_checkouts k where order_id='${id}'`)),row=id=>JSON.parse(sql(`select to_jsonb(d) from public.mi_tierra_deliveries d where order_id='${id}'`));
const made=async x=>{const b=request(x),r=await tablet(b);assert.equal(r.status,200,JSON.stringify(r));const id=sql(`select id from public.mi_tierra_orders where merchant_id='${SHOP}' and external_ref='${b.externalRef}'`);return {id,...lock(id)}};
const act=(who,id,event,attempt)=>as(who,'mt_delivery_action',{p_id:id,p_event:event,p_attempt:attempt,p_reason:null,p_confirm:true});
const view=(who=cookie,m=SHOP)=>as(who,'hoc_merchant_checkouts',{p_merchant:m}),denied=(fn,words=/unavailable|denied|only|required|permission/i)=>assert.throws(fn,words);
const pay=async(c,change)=>{const o=store.order(c,change);return {o,first:await notice(store.paid(o)),second:await notice(store.transaction(o))}};
const ledger=id=>JSON.parse(sql(`select coalesce(jsonb_object_agg(account,cents),'{}') from (select account,sum(cents) cents from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where j.order_id='${id}' group by 1) x`));

await proof('off for every merchant, and real payments cannot be opened by a setting',()=>{
 assert.equal(sql(`select bool_and(payment_proof='staff') from mt_private.hoc_merchants`),'t');assert.throws(()=>sql('update mt_private.hoc_paid_gate set live_enabled=true'),/check constraint/);
 assert.throws(()=>sql(`update mt_private.hoc_merchants set payment_proof='signed' where slug='${SHOP}'`),/hoc_signed_needs_v2/);
 assert.throws(()=>sql(line('service_role','','hoc_merchant_notice',{p_merchant:SHOP,p_notice:{}})),/closed/)});
sql(`update mt_private.hoc_merchants set price_version='v2',payment_proof='signed' where slug='${SHOP}'`);
await proof('one request freezes every amount once, and a repeat must be identical',async()=>{
 const b=request();assert.equal((await tablet(b)).status,200);assert.equal((await tablet(b)).status,200);assert.equal((await tablet({...b,tipCents:400,confirmedTotalCents:b.confirmedTotalCents-100})).status,409);
 const id=sql(`select id from public.mi_tierra_orders where external_ref='${b.externalRef}' and merchant_id='${SHOP}'`),k=lock(id);assert.match(k.code,/^HOC-[0-9A-F]{12}$/);
 assert.deepEqual([k.food_cents,k.discount_cents,k.tax_cents,k.driver_fee_cents,k.hoc_fee_cents,k.tip_cents,k.total_cents],[2700,300,189,1050,100,500,4539]);assert.equal(Math.round((Date.parse(k.expires_at)-Date.parse(k.created_at))/6e4),120);
 assert.throws(()=>sql(`update mt_private.hoc_checkouts set tip_cents=0 where order_id='${id}'`),/permanent/);
 for(const x of ["address='99 Other Street'","zip='47203'"])assert.throws(()=>sql(`update public.mi_tierra_deliveries set ${x} where order_id='${id}'`),/frozen/)});
await proof('distance limits through the tablet: exact fees to 7.5 miles, nothing beyond',async()=>{
 for(const [m,status,fee] of [[3218,200,600],[12070,200,1500],[12071,422],[16093,422],[16094,422]]){meters=m;const r=await tablet({action:'quote'});assert.equal(r.status,status);if(fee)assert.equal(r.driverFeeCents,fee)}meters=7644});
await proof('no staff member can call it paid, on the tablet or by a direct call',async()=>{
 const c=await made();for(const provider of ['shopify','other-pos'])assert.throws(()=>as(cookie,'hoc_payment_action',{p_id:c.id,p_action:'confirm',p_provider:provider,p_reference:'1001',p_total_cents:c.total_cents,p_delivery_cents:1150}),/Signed payment proof required/);
 act(cookie,c.id,'accepted',0);assert.throws(()=>act(cookie,c.id,'ready',0),/payment/i);
 for(const who of [cookie,driver,operator])denied(()=>as(who,'hoc_merchant_notice',{p_merchant:SHOP,p_notice:{}}));denied(()=>as(cookie,'hoc_external_request',{p_merchant:SHOP,p_actor:cookie,p_order:{},p_delivery:{}}));
 for(const t of ['hoc_checkouts','hoc_merchant_proofs','hoc_merchant_notices','hoc_paid_gate'])for(const role of ['authenticated','service_role'])denied(()=>sql(`set request.jwt.claim.sub='${cookie}';set role ${role};select * from mt_private.${t}`));
 denied(()=>sql(`set request.jwt.claim.sub='${cookie}';set role authenticated;update public.mi_tierra_deliveries set payment_status='confirmed' where order_id='${c.id}'`));
 // The older paid-only call cannot be used to get around the frozen checkout either.
 const old={external_ref:'OLD-1',request_id:uuid(),customer_name:'Sample Guest',customer_phone:'+18125550188',pickup_time:new Date().toISOString(),subtotal_cents:2700,paid:true},to={address:'12 Fictional Street',city:'Columbus',zip:'47201',distance_meters:7644,driver_fee_cents:817,hoc_fee_cents:100,pickup_address:'Synthetic pickup '+SHOP};
 assert.throws(()=>sql(line('service_role','','hoc_external_delivery',{p_merchant:SHOP,p_actor:cookie,p_order:old,p_delivery:to})),/Price rule changed/)});
let done;
await proof('paid only when the signed order and the signed card payment both match, in either order',async()=>{
 const a=await made(),x=await pay(a);assert.deepEqual([x.first.result,x.second.result],['waiting','confirmed']);let d=row(a.id);
 assert.deepEqual([d.payment_status,d.payment_provider,d.payment_total_cents,d.payment_delivery_cents,d.payment_confirmed_by],['confirmed','shopify',4539,1150,null]);assert.ok(d.payment_proof_id);
 const b=await made(),o=store.order(b);assert.equal((await notice(store.transaction(o))).result,'recorded');assert.equal((await notice(store.paid(o))).result,'confirmed');done={...a,o:x.o}});
await proof('repeats, eight at once, make one receipt and one confirmation',async()=>{
 const c=await made(),o=store.order(c),t=store.transaction(o),p=store.paid(o);await notice(p.clone());const all=await Promise.all(Array.from({length:8},()=>notice(t.clone())));assert.ok(all.every(r=>r.status===200&&r.result!=='review'));assert.equal(row(c.id).payment_status,'confirmed');
 assert.equal(sql(`select count(*) from mt_private.hoc_payment_receipts where order_id='${c.id}'`),'1');assert.equal(row(c.id).events.filter(e=>e.event==='payment_confirmed').length,1);
 const later=structuredClone(o);later.updated_at=new Date(Date.now()+1000).toISOString();assert.equal((await notice(store.paid(later))).result,'confirmed','a changed copy of the same order changes nothing');assert.equal(row(c.id).events.filter(e=>e.event==='payment_confirmed').length,1)});
await proof('two shopify orders for one request: one counts, the other needs a check',async()=>{
 const c=await made(),x=store.order(c),y=store.order(c);await notice(store.paid(x));await notice(store.paid(y));const r=await Promise.all([notice(store.transaction(x)),notice(store.transaction(y))]);assert.deepEqual(r.map(v=>v.result).sort(),['confirmed','review']);assert.ok(view().attention.some(a=>a.code===c.code&&a.reason==='second_payment'))});
await proof('every mismatch is refused, and the request stays unpaid',async()=>{
 const minutes=m=>new Date(Date.now()+m*6e4).toISOString(),fee=(o,t)=>o.line_items.find(l=>l.title.startsWith(t));
 for(const [why,change] of [['amount_mismatch',o=>{fee(o,'Driver tip').price='4.00'}],['amount_mismatch',o=>{o.total_price=o.current_total_price='45.40'}],['amount_mismatch',o=>{fee(o,'HOC driver').price='8.17'}],['amount_mismatch',o=>{o.line_items.push({...fee(o,'HOC software')})}],['amount_mismatch',o=>{o.total_tax='2.89'}],['amount_mismatch',o=>{o.currency=o.presentment_currency='CAD'}],
  ['live_closed',o=>{o.test=false}],['manual_payment',o=>{o.payment_gateway_names=['manual']}],['paid_before_quote',o=>{o.processed_at=minutes(-10)}],['quote_expired',o=>{o.processed_at=minutes(121)}],['stale',o=>{o.updated_at=minutes(-3000)}],['refunded_or_cancelled',o=>{o.cancelled_at=minutes(0)}],
  ['no_match',o=>{o.line_items=o.line_items.map(l=>({...l,title:l.title.replace(/HOC-[0-9A-F]{12}/,'HOC-FFFFFFFFFFFF')}))}]]){
  const c=await made(),o=store.order(c);change(o);const p=await notice(store.paid(o)),t=await notice(store.transaction(o));assert.deepEqual([p.result,t.result],['review','review'],why);assert.equal(row(c.id).payment_status,'awaiting',why);assert.equal(sql(`select reason from mt_private.hoc_merchant_notices where kind='paid' order by received_at desc limit 1`),why)}
 const c=await made(),o=store.order(c);await notice(store.paid(o));assert.equal((await notice(store.transaction(o,{gateway:'manual'}))).result,'review','marked paid by hand');assert.equal(row(c.id).payment_status,'awaiting');
 const s=await made(),q=store.order(s);await notice(store.paid(q));assert.equal((await notice(store.transaction(q,{amount:'10.00'}))).result,'waiting','part of the money');assert.equal(row(s.id).payment_status,'awaiting')});
await proof('one card payment is never counted twice, and a paid notice cannot be passed off as a cancellation',async()=>{
 const c=await made(),o=store.order(c),half=store.payment(o,{amount:'22.70'});await notice(store.paid(o));assert.equal((await notice(store.notice('order_transactions/create',half))).result,'waiting');
 await notice(store.notice('order_transactions/create',{...half,processed_at:new Date(Date.now()+1000).toISOString()}));assert.equal(row(c.id).payment_status,'awaiting');assert.equal((await notice(store.transaction(o,{amount:'22.69'}))).result,'confirmed');
 assert.equal((await notice(store.notice('orders/cancelled',{...o,note:'x'}))).result,'ignored');assert.equal(row(c.id).payment_hold,null)});
await proof('a bad signature or another store changes nothing',async()=>{const c=await made(),o=store.order(c),count=()=>sql('select count(*) from mt_private.hoc_merchant_notices'),before=count();
 for(const x of [{key:'another-pretend-secret'},{from:'apna-test.myshopify.com'}]){assert.equal((await notice(store.paid(o,x))).status,401);assert.equal((await notice(store.transaction(o,{},x))).status,401)}assert.equal(count(),before)});
await proof('another shop, a driver and an operator see and change nothing of this shop',async()=>{
 const c=await made();for(const who of [apna,driver,operator]){denied(()=>view(who));denied(()=>as(who,'hoc_payment_action',{p_id:c.id,p_action:'link_sent'}));assert.throws(()=>act(who,c.id,'accepted',0));assert.equal(sql(`set request.jwt.claim.sub='${who}';set role authenticated;select count(*) from public.mi_tierra_orders where id='${c.id}'`),'0')}
 for(const name of ['mt_driver_jobs','hoc_pay_balances'])denied(()=>as(cookie,name));denied(()=>as(cookie,'hoc_weekly_scorecard',{p_monday:'2026-12-28'}));denied(()=>as(cookie,'hoc_pay_settle',{p_merchant:SHOP,p_cents:1,p_reference:'X'}));
 actor=apna;assert.equal((await tablet(request())).status,403);actor=cookie;assert.throws(()=>sql(line('service_role','','hoc_merchant_notice',{p_merchant:'apna-kitchen',p_notice:{}})),/closed/)});
await proof('cancelled or refunded before pickup: the order cannot leave, and the shop is told',async()=>{
 const a=await made(),x=await pay(a);assert.equal((await notice(store.refunded(x.o,500,[x.o.line_items[0]]))).result,'recorded','food refund alone');assert.equal(row(a.id).payment_hold,null);
 assert.equal((await notice(store.refunded(x.o,1050,[x.o.line_items[1]]))).result,'held');act(cookie,a.id,'accepted',0);assert.throws(()=>act(cookie,a.id,'ready',0),/hold/);assert.equal(view().orders[a.id].refunded_cents,1550);assert.equal(view().orders[a.id].hold,'refunded');
 act(cookie,a.id,'cancelled',0);assert.equal(view().attention.find(t=>t.code===a.code).total_cents,2989,'still owed back to the customer');await notice(store.refunded(x.o,2989,x.o.line_items));assert.ok(!view().attention.some(t=>t.code===a.code));assert.deepEqual(ledger(a.id),{});
 const b=await made(),y=await pay(b);assert.equal((await notice(store.cancelled(y.o))).result,'held');assert.equal(row(b.id).payment_hold,'cancelled');
 const c=await made(),o=store.order(c);await notice(store.cancelled(o));await notice(store.paid(o));assert.equal((await notice(store.transaction(o))).result,'review','a cancellation that arrives first still counts');
 const e=await made();act(cookie,e.id,'cancelled',0);const z=await pay(e);assert.equal(z.second.result,'review');assert.ok(view().attention.some(t=>t.code===e.code&&t.reason==='delivery_closed'),'paid after the shop cancelled')});
await proof('food refunds add up: past the food that was paid, or on a line not in the order, the order is held',async()=>{
 const a=await made(),x=await pay(a),food=x.o.line_items[0],back=(cents,change)=>notice(store.refunded(x.o,cents,[food],change));
 assert.equal((await back(2000,{tax:100})).result,'recorded');assert.equal((await back(889,{tax:89})).result,'recorded');assert.equal(row(a.id).payment_hold,null);assert.equal((await back(1)).result,'held','one cent more than the food and tax');
 for(const change of [{transactions:[{kind:'refund',status:'pending',amount:'5.00',currency:'USD',test:true}]},{order_adjustments:[{amount:'-1.00'}]}]){const b=await made(),y=await pay(b);assert.equal((await notice(store.refunded(y.o,500,[y.o.line_items[0]],change))).result,'held')}
 const b=await made(),y=await pay(b);assert.equal((await notice(store.refunded(y.o,3450,[y.o.line_items[0]],{refund_line_items:[{line_item_id:y.o.line_items[0].id,quantity:1,subtotal:'1.00',total_tax:'0.07',line_item:{title:'Sample cookie box'}}]}))).result,'held','$34.50 on a $1.00 line');
 const e=await made(),z=await pay(e);assert.equal((await notice(store.refunded(z.o,500,[{...z.o.line_items[0],id:999}]))).result,'held','a line that was not in the order')});
await proof('a hold takes the offer back: no driver can see, claim or collect it',async()=>{
 for(const w of [driver,other])as(w,'mt_driver_set_available',{p_available:true});const sees=(w,id)=>as(w,'mt_driver_jobs').some(j=>j.id===id),offered=async()=>{const c=await made(),x=await pay(c);for(const e of ['accepted','ready','assigned'])act(cookie,c.id,e,0);return {...c,o:x.o}};
 const a=await offered();assert.ok(sees(driver,a.id)&&sees(other,a.id));assert.equal((await notice(store.refunded(a.o,1050,[a.o.line_items[1]]))).result,'held');assert.equal(row(a.id).status,'ready');
 for(const w of [driver,other]){assert.ok(!sees(w,a.id));assert.throws(()=>as(w,'mt_driver_offer',{p_id:a.id,p_attempt:1,p_accept:true}),/Offer changed/);assert.throws(()=>act(w,a.id,'picked_up',1))}assert.throws(()=>act(cookie,a.id,'assigned',1),/hold/);
 const b=await offered();as(driver,'mt_driver_offer',{p_id:b.id,p_attempt:1,p_accept:true});assert.equal((await notice(store.cancelled(b.o))).result,'held','after a driver accepted');
 assert.ok(!sees(driver,b.id)&&!sees(other,b.id));assert.throws(()=>act(driver,b.id,'picked_up',1));assert.throws(()=>as(driver,'mt_driver_offer',{p_id:b.id,p_attempt:1,p_accept:true}));assert.equal(row(b.id).assigned_driver_id,null);
 for(const x of ["status='assigned'",`status='assigned',assigned_driver_id='${driver}',driver_accepted_attempt=1`])assert.throws(()=>sql(`update public.mi_tierra_deliveries set ${x} where order_id='${b.id}'`),/hold/);
 const c=await offered(),race=await Promise.allSettled([notice(store.cancelled(c.o)),sqlAsync(line('authenticated',driver,'mt_driver_offer',{p_id:c.id,p_attempt:1,p_accept:true}))]);assert.equal(race[0].value.result,'held');const d=row(c.id);assert.deepEqual([d.status,d.assigned_driver_id],['ready',null],'a claim at the same moment never survives the hold');
 for(const x of [a,b,c]){act(cookie,x.id,'cancelled',1);assert.deepEqual(ledger(x.id),{})}});
await proof('delivery with HOC Pay off: $10.50 fee and $5.00 tip to the driver, $1.00 to HOC, no food money',async()=>{
 for(const w of [driver,other])as(w,'mt_driver_set_available',{p_available:true});act(cookie,done.id,'accepted',0);act(cookie,done.id,'ready',0);act(cookie,done.id,'assigned',0);
 const seen=as(driver,'mt_driver_jobs').find(j=>j.id===done.id).delivery;assert.deepEqual([seen.driver_fee_cents,seen.tip_cents],[1050,500]);
 as(driver,'mt_driver_offer',{p_id:done.id,p_attempt:1,p_accept:true});assert.throws(()=>as(other,'mt_driver_offer',{p_id:done.id,p_attempt:1,p_accept:true}));act(driver,done.id,'picked_up',1);
 assert.equal((await notice(store.refunded(done.o,1550,done.o.line_items.slice(1)))).result,'held');act(driver,done.id,'handed_off',1);
 assert.deepEqual(ledger(done.id),{merchant_receivable:1650,driver_payable:-1050,driver_tip_payable:-500,hoc_fee_revenue:-100},'a refund while the order is out never takes back driver pay');
 const before=ledger(done.id);assert.equal((await notice(store.cancelled(done.o))).result,'recorded');assert.deepEqual(ledger(done.id),before);assert.throws(()=>act(driver,done.id,'handed_off',1))});
await proof('weekly settlement works with HOC Pay off, exactly once, for the operator only',()=>{
 const due=as(operator,'hoc_pay_balances',{p_test:true})[SHOP].merchant_receivable;assert.ok(due>=1650);const settle=(c,r='WEEK-PRETEND')=>as(operator,'hoc_pay_settle',{p_merchant:SHOP,p_cents:c,p_reference:r,p_test:true});assert.throws(()=>settle(due+1),/more than/);
 assert.equal(settle(1650).due_cents,due-1650);assert.equal(settle(1650).due_cents,due-1650,'the same entry again');assert.throws(()=>settle(1000),/already used/);assert.throws(()=>as(operator,'hoc_pay_settle',{p_merchant:'zwanzigz-pizza-and-brewing',p_cents:1,p_reference:'X',p_test:true}),/off/);
 assert.equal(sql(`select coalesce(sum(cents),0) from mt_private.hoc_pay_entries`),'0')});
await proof('test payments are never counted as real orders',()=>{const monday=sql(`select date_trunc('week',now() at time zone 'America/Indiana/Indianapolis')::date`),of=t=>as(operator,'hoc_weekly_scorecard',{p_monday:monday,p_sandbox:t}).merchants.find(m=>m.merchant_id===SHOP);
 assert.equal(sql(`select count(*) from mt_private.hoc_merchant_proofs where not test`),'0');const proofs=Number(sql('select count(*) from mt_private.hoc_merchant_proofs'));assert.ok(of(true).paid_orders>=proofs);sql(`delete from mt_private.hoc_payment_receipts where order_id not in (select order_id from mt_private.hoc_merchant_proofs)`);assert.equal(of(false).paid_orders,0)});
await proof('no customer detail or secret is stored with the proof',()=>{const all=sql(`select jsonb_agg(to_jsonb(n))::text||(select jsonb_agg(to_jsonb(k))::text from mt_private.hoc_checkouts k) from mt_private.hoc_merchant_notices n`);assert.doesNotMatch(all,/Sample Guest|5550188|Fictional|pretend-signing/)});
