// Disposable database only, called by run.sh. A shop that confirms payments itself, with HOC Pay off.
// What it owes, and the payments the operator records. Every person, order and payment is invented.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
const [cmd,...base]=process.argv.slice(2),flags=[...base,'-v','ON_ERROR_STOP=1','-qAt'];
const sql=text=>{const r=spawnSync(cmd,flags,{input:text,encoding:'utf8'});if(r.status)throw new Error(r.stderr.trim());return r.stdout.trim()};
const later=text=>new Promise(ok=>{const p=spawn(cmd,flags);let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);p.on('close',c=>ok({ok:!c,text:(c?err:out).trim()}));p.stdin.end(text)});
const lit=v=>v===null||v===undefined?'null':typeof v==='number'||typeof v==='boolean'?String(v):`'${(typeof v==='object'?JSON.stringify(v):String(v)).replaceAll("'","''")}'`;
const line=(who,name,args,role='authenticated')=>`set request.jwt.claim.sub='${who}';set role ${role};select to_jsonb(public.${name}(${Object.entries(args).map(([k,v])=>`${k}=>${lit(v)}`).join(',')}));`;
const as=(who,name,args={},role)=>{const out=sql(line(who,name,args,role));return out?JSON.parse(out):null};
const proof=async(name,fn)=>{try{await fn();console.log('PASS shop payments: '+name)}catch(e){console.log('FAIL shop payments: '+name);throw e}};
let n=0;const uuid=()=>`c1000000-0000-4000-8000-${String(++n).padStart(12,'0')}`;
const [shopper,neighbour,driver,operator]=Array.from({length:4},uuid),SHOP='winnie-mochi-donut',NEXT='zwanzigz-pizza-and-brewing',MI='mi-tierra';
sql(`update mt_private.hoc_pay_gate set sandbox_enabled=false;update mt_private.driver_presence set available=false;
insert into auth.users values('${shopper}','pay-shop@example.test',now()),('${neighbour}','pay-next@example.test',now()),('${driver}','pay-driver@example.test',now()),('${operator}','pay-operator@example.test',now());
insert into mt_private.driver_invited(email) values('pay-driver@example.test');insert into mt_private.hoc_network_operators values('${operator}');insert into mt_private.hoc_merchant_staff values('${SHOP}','${shopper}'),('${NEXT}','${neighbour}');
update mt_private.hoc_merchants set intake_enabled=true,pickup_address='Synthetic pickup '||slug where slug in ('${SHOP}','${NEXT}');`);
as(driver,'mt_driver_set_available',{p_available:true});
const today=sql(`select (now() at time zone 'America/Indiana/Indianapolis')::date`);
const act=(who,id,event,attempt=0,reason=null)=>as(who,'mt_delivery_action',{p_id:id,p_event:event,p_attempt:attempt,p_reason:reason,p_confirm:true});
// An order at the shop's own register: $6.66 to the driver and the $1.00 HOC fee.
const place=(shop=SHOP)=>{const r=uuid(),who=shop===SHOP?shopper:neighbour;return as('','hoc_external_request',{p_merchant:shop,p_actor:who,p_order:{external_ref:'POS-'+n,request_id:r,customer_name:'Sample Guest',customer_phone:'+18125550166',pickup_time:new Date(Date.now()+36e5).toISOString(),subtotal_cents:3000},p_delivery:{pickup_address:'Synthetic pickup '+shop,address:'12 Fictional Street',city:'Columbus',zip:'47201',distance_meters:4000,driver_fee_cents:666,hoc_fee_cents:100}},'service_role').id};
const confirm=(id,who=shopper)=>as(who,'hoc_payment_action',{p_id:id,p_action:'confirm',p_provider:'other-pos',p_reference:'REC-'+id.slice(-6),p_total_cents:3766,p_delivery_cents:766});
const send=(id,who=shopper,steps=['accepted','ready','assigned'])=>{for(const e of steps)act(who,id,e);as(driver,'mt_driver_offer',{p_id:id,p_attempt:1,p_accept:true});act(driver,id,'picked_up',1)};
const deliver=(shop=SHOP)=>{const who=shop===SHOP?shopper:neighbour,id=place(shop);confirm(id,who);send(id,who);act(driver,id,'handed_off',1);return id};
const account=(shop=SHOP)=>as(operator,'hoc_shop_account',{p_merchant:shop}),owes=shop=>account(shop).owes_now_cents;
const pay=(x={})=>({p_id:uuid(),p_merchant:SHOP,p_cents:766,p_reference:'Check '+n,p_received:today,...x}),record=x=>as(operator,'hoc_shop_payment_record',x);
const count=q=>Number(sql(`select count(*) from ${q}`));

await proof('no debt until the driver finishes, then exactly one, however often it is sent',()=>{
 assert.equal(owes(),0);const id=place();assert.equal(owes(),0);confirm(id);confirm(id);assert.equal(owes(),0,'paid at the shop, not delivered');
 for(const e of ['accepted','ready','assigned']){act(shopper,id,e);assert.equal(owes(),0,e)}as(driver,'mt_driver_offer',{p_id:id,p_attempt:1,p_accept:true});assert.equal(owes(),0);act(driver,id,'picked_up',1);assert.equal(owes(),0,'on the road');
 act(driver,id,'handed_off',1);assert.equal(owes(),766);for(let i=0;i<2;i++)assert.throws(()=>act(driver,id,'handed_off',1));assert.throws(()=>sql(`insert into mt_private.driver_earnings(order_id,driver_id,day,delivered_at,driver_cents,hoc_cents,merchant_id) values('${id}','${driver}','${today}',now(),666,100,'${SHOP}')`),/duplicate/);
 assert.equal(owes(),766);assert.equal(count(`mt_private.hoc_pay_journals where order_id='${id}'`),1);const [d]=account().deliveries;assert.deepEqual([d.order_id,d.driver_fee_cents,d.tip_cents,d.hoc_fee_cents,d.owed_cents,d.day],[id,666,0,100,766,today]);
});
await proof('a cancelled order never makes a debt, and a failed trip counts only once it is delivered',()=>{
 const before=owes(),gone=place();confirm(gone);act(shopper,gone,'accepted');act(shopper,gone,'cancelled');assert.equal(owes(),before);
 const again=place();confirm(again);send(again);act(driver,again,'failed',1,'recipient_unavailable');assert.equal(owes(),before);act(shopper,again,'returned',1);assert.equal(owes(),before);
 act(shopper,again,'rescheduled',1);const state=()=>JSON.parse(sql(`select to_jsonb(d) from public.mi_tierra_deliveries d where order_id='${again}'`));
 for(let i=0;i<3&&state().status!=='assigned';i++)act(shopper,again,{new:'accepted',accepted:'ready',ready:'assigned'}[state().status],state().attempt);const a=state().attempt;as(driver,'mt_driver_set_available',{p_available:true});
 as(driver,'mt_driver_offer',{p_id:again,p_attempt:a,p_accept:true});act(driver,again,'picked_up',a);act(driver,again,'handed_off',a);assert.equal(owes(),before+766,'one debt after two trips');
});
await proof('one shop at a time, and only for the operator',()=>{
 const other=deliver(NEXT);assert.equal(owes(NEXT),766);assert.ok(!account().deliveries.some(d=>d.order_id===other));assert.equal(account(NEXT).merchant,NEXT);const p=pay();
 for(const who of [shopper,neighbour,driver,''])for(const [name,args] of [['hoc_shop_account',{p_merchant:SHOP}],['hoc_shop_payment_record',p],['hoc_shop_payment_void',{p_id:p.p_id,p_merchant:SHOP}]])assert.throws(()=>as(who,name,args),/operator only/i);
 for(const role of ['anon','service_role'])for(const [name,args] of [['hoc_shop_account',{p_merchant:SHOP}],['hoc_shop_payment_record',p]])assert.throws(()=>as(operator,name,args,role),/permission denied/);
 for(const role of ['anon','authenticated','service_role'])assert.throws(()=>sql(`set request.jwt.claim.sub='${operator}';set role ${role};select * from mt_private.hoc_shop_payments`),/permission denied/);
 for(const f of ['hoc_shop_owes(text)','hoc_pay_post(text,text,uuid,text,jsonb,boolean)'])assert.equal(sql(`select has_function_privilege('authenticated','mt_private.${f}','execute')`),'f');assert.throws(()=>as(operator,'hoc_shop_account',{p_merchant:'nobody'}),/Choose a shop/);
});
await proof('a payment is recorded once, never above what is owed, and other shops do not move',async()=>{
 const before=owes(),next=owes(NEXT),p=pay({p_cents:500,p_reference:'Check 1042'});assert.equal(record(p).owes_now_cents,before-500,'part payment');assert.equal(record(p).owes_now_cents,before-500,'the same entry again changes nothing');
 for(const x of [{...p,p_cents:400},{...p,p_reference:'Check 1043'},{...p,p_merchant:NEXT}])assert.throws(()=>record(x),/already used/);assert.throws(()=>record(pay({p_cents:1,p_reference:'check 1042'})),/already recorded/);assert.throws(()=>record(pay({p_cents:before-499})),/more than this shop owes/);
 const far=sql(`select date '${today}'+1`);for(const x of [{p_cents:0},{p_cents:-1},{p_cents:null},{p_received:far},{p_received:null},{p_reference:''},{p_reference:'4242 4242 4242 4242'},{p_reference:'acct 000123456789'},{p_merchant:'nobody'}])assert.throws(()=>record(pay(x)),/Check the date/,JSON.stringify(x));
 const left=before-500,[a,b]=await Promise.all([1,2].map(()=>later(line(operator,'hoc_shop_payment_record',pay({p_cents:left})))));assert.deepEqual([a.ok,b.ok].sort(),[false,true],'two at once cannot both take the balance');assert.equal(owes(),0);assert.equal(owes(NEXT),next);
 const v=account();assert.equal(v.delivered_cents-v.paid_cents,v.owes_now_cents);assert.equal(v.weeks.reduce((t,w)=>t+w.owed_cents,0),v.delivered_cents);assert.equal(v.payments.length,2);assert.doesNotMatch(JSON.stringify(v),/Sample Guest|5550166|Fictional/);
});
await proof('a mistake is reversed, stays on record and can be entered again correctly',()=>{
 deliver();const p=pay({p_cents:700,p_reference:'Check 2000'}),before=owes();record(p);const off=x=>as(operator,'hoc_shop_payment_void',{p_id:p.p_id,p_merchant:SHOP,...x});assert.throws(()=>off({p_merchant:NEXT}),/not found/);
 assert.equal(off().owes_now_cents,before);assert.equal(off().owes_now_cents,before,'voiding twice changes nothing');assert.throws(()=>record(p),/already used/);assert.equal(record(pay({p_cents:70,p_reference:'Check 2000'})).owes_now_cents,before-70);
 assert.deepEqual(account().payments.filter(x=>x.reference==='Check 2000').map(x=>[x.cents,x.voided]).sort(),[[70,false],[700,true]]);assert.equal(count(`mt_private.hoc_pay_journals where source_key like 'shop-payment%${p.p_id}'`),2);
 for(const q of [`update mt_private.hoc_shop_payments set cents=1`,`update mt_private.hoc_shop_payments set voided_at=null,voided_by=null where voided_at is not null`,`delete from mt_private.hoc_shop_payments`])assert.throws(()=>sql(q),/permanent/);
 assert.equal(sql(`select count(*) from (select 1 from mt_private.hoc_pay_entries group by journal_id having sum(cents)<>0) x`),'0');
});
await proof('HOC Pay and its own settlement stay shut, and shop staff refunds change no debt by themselves',()=>{
 assert.equal(sql('select sandbox_enabled from mt_private.hoc_pay_gate'),'f');assert.equal(sql('select live_enabled from mt_private.hoc_paid_gate'),'f');assert.throws(()=>as(operator,'hoc_pay_settle',{p_merchant:SHOP,p_cents:1,p_reference:'X'}),/off/);
 const id=deliver(),before=owes();for(const a of ['refund','unconfirm','cancel'])assert.throws(()=>as(shopper,'hoc_payment_action',{p_id:id,p_action:a}),/unavailable/);assert.equal(owes(),before);
 assert.equal(as(driver,'mt_driver_pnl',{p_start:today,p_end:today}).test.earnings.orders,0);
});
