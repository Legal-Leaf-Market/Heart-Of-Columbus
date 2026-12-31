// SIMULATED provider for tests. It copies the documented behavior we depend on: saved
// idempotent results, errors on changed parameters, keys forgotten after a day, card copies
// that are independent objects. It is not evidence that the real provider accepts a request.
const PLATFORM='acct_platform1';
export function stripeSimulator({accounts=['acct_flowtest1'],tag='sim'}={}){
 let n=0,now=Date.now();const id=p=>`${p}_${tag}${String(++n).padStart(6,'0')}`,saved=new Map(),db=new Map(),calls=[],plan=[];
 const put=(o,account)=>(db.set(o.id,{account,o}),o),get=(i,account)=>{const x=db.get(i);return x&&x.account===account?x.o:null};
 const err=(status,type,code)=>({status,body:{error:{type,code,message:'SECRET provider text pi_x_secret_y'}}});
 function run(method,path,q,b,account){
  const [,root,oid,act]=path.split('/');
  if(root==='account')return {id:PLATFORM};
  if(root==='accounts')return accounts.includes(oid)?{id:oid,charges_enabled:true,payouts_enabled:true,capabilities:{card_payments:'active'},controller:{type:'application',is_controller:true,fees:{payer:'account'},losses:{payments:'stripe'},requirement_collection:'stripe',stripe_dashboard:{type:'full'}}}:err(404,'invalid_request_error','resource_missing');
  if(root==='customers')return put({id:id('cus'),object:'customer',livemode:false},account);
  if(root==='setup_intents'&&method==='POST')return put({id:id('seti'),object:'setup_intent',livemode:false,status:'requires_payment_method',usage:b.usage,customer:b.customer,metadata:{hoc_consent_id:b['metadata[hoc_consent_id]']},client_secret:'seti_secret_value'},account);
  if(root==='setup_intents')return get(oid,account);
  if(root==='payment_methods'&&act==='detach'){const m=get(oid,account);m.customer=null;return m}
  if(root==='payment_methods'&&method==='POST'){const src=get(b.payment_method,PLATFORM);return src&&src.customer===b.customer?put({...src,id:id('pm'),customer:null},account):err(400,'invalid_request_error','resource_missing')}
  if(root==='payment_methods')return get(oid,account);
  if(root==='payment_intents'&&act==='cancel'){const p=get(oid,account);if(p.status==='succeeded')return err(400,'invalid_request_error','payment_intent_unexpected_state');p.status='canceled';return p}
  if(root==='payment_intents'&&method==='POST')return put({id:id('pi'),object:'payment_intent',livemode:false,created:Math.floor(now/1000),status:'requires_confirmation',currency:b.currency,amount:Number(b.amount),amount_received:0,application_fee_amount:Number(b.application_fee_amount),capture_method:'automatic_async',payment_method:b.payment_method,
   metadata:{hoc_attempt_id:b['metadata[hoc_attempt_id]'],hoc_order_id:b['metadata[hoc_order_id]'],hoc_merchant:b['metadata[hoc_merchant]'],...(b['metadata[hoc_tip_cents]']?{hoc_tip_cents:b['metadata[hoc_tip_cents]']}:{})},transfer_data:null,on_behalf_of:null,latest_charge:null,client_secret:'pi_secret_value'},account);
  if(root==='payment_intents'&&!oid)return {object:'list',has_more:false,data:[...db.values()].filter(x=>x.account===account&&x.o.object==='payment_intent').map(x=>x.o)};
  if(root==='payment_intents')return get(oid,account);
  // Refund objects carry no livemode, like the real ones.
  const label={metadata:{hoc_component:b['metadata[hoc_component]'],hoc_attempt_id:b['metadata[hoc_attempt_id]']}},of=t=>[...db.values()].filter(x=>x.account===account&&x.o.object===t).map(x=>x.o);
  if(root==='application_fees'&&act==='refunds'){if(method==='GET')return {object:'list',has_more:false,data:of('fee_refund').filter(x=>x.fee===oid)};get(oid,PLATFORM).amount_refunded+=Number(b.amount);return put({id:id('fr'),object:'fee_refund',fee:oid,amount:Number(b.amount),...label},account)}
  if(root==='refunds'){if(method==='GET')return {object:'list',has_more:false,data:of('refund').filter(x=>x.payment_intent===q.get('payment_intent'))};const c=get(b.payment_intent,account).latest_charge;c.amount_refunded+=Number(b.amount);c.refunded=c.amount_refunded===c.amount;return put({id:id('re'),object:'refund',status:'succeeded',payment_intent:b.payment_intent,amount:Number(b.amount),...label},account)}
  if(root==='application_fees')return get(oid,PLATFORM);
  if(root==='disputes')return {object:'list',has_more:false,data:[...db.values()].filter(x=>x.account===account&&x.o.object==='dispute'&&x.o.payment_intent===q.get('payment_intent')).map(x=>x.o)};
  throw new Error('Unexpected provider call '+method+' '+path);
 }
 const fetchImpl=async(url,o)=>{
  const u=new URL(url);if(u.origin!=='https://api.stripe.com')throw new Error('Wrong host');
  const path=u.pathname.replace('/v1',''),b=o.body?Object.fromEntries(o.body):{},account=o.headers['Stripe-Account']||PLATFORM,k=o.headers['Idempotency-Key'];
  calls.push({method:o.method,path,body:b,account,key:k,version:o.headers['Stripe-Version']});
  const fault=plan.find(f=>f.method===o.method&&path===f.path&&f.times>0);if(fault)fault.times--;
  if(fault?.when==='before')throw new Error('network');
  if(fault?.status)return Response.json(err(fault.status,'api_error',null).body,{status:fault.status});
  const slot=account+':'+k,sig=path+JSON.stringify(b);let r;
  if(k&&saved.has(slot)&&saved.get(slot).at>now-864e5){const s=saved.get(slot);r=s.sig===sig?s.r:err(400,'idempotency_error',null)}
  else{r=run(o.method,path,u.searchParams,b,account)??err(404,'invalid_request_error','resource_missing');if(k)saved.set(slot,{sig,r:structuredClone(r),at:now})}
  if(fault?.when==='after')throw new Error('network');
  return Response.json(r.body||r,{status:r.status>=400?r.status:200});
 };
 return {PLATFORM,fetchImpl,calls,
  count:p=>calls.filter(c=>c.method==='POST'&&c.path===p).length,
  made:object=>[...db.values()].filter(x=>x.o.object===object).map(x=>x.o),
  fault:(method,path,f)=>plan.push({method,path,times:1,...f}),
  advance:ms=>{now+=ms},
  saveCard(setupId){const s=get(setupId,PLATFORM),m=put({id:id('pm'),object:'payment_method',livemode:false,type:'card',customer:s.customer,card:{brand:'visa',last4:'4242',exp_month:12,exp_year:2099}},PLATFORM);s.status='succeeded';s.payment_method=m},
  // Stands in for the customer confirming in hosted fields, never for a server charge.
  confirm(intentId,{decline=false}={}){const {o:p,account}=db.get(intentId);if(p.status==='canceled')throw new Error('canceled');if(decline){p.status='requires_payment_method';p.last_payment_error={decline_code:'insufficient_funds'};return p}
   const c={id:id('ch'),object:'charge',livemode:false,payment_intent:p.id,paid:true,captured:true,status:'succeeded',currency:'usd',amount:p.amount,amount_captured:p.amount,amount_refunded:0,refunded:false,disputed:false,application_fee_amount:p.application_fee_amount};
   const f=put({id:id('fee'),object:'application_fee',livemode:false,account,charge:c.id,currency:'usd',amount:p.application_fee_amount,amount_refunded:0},PLATFORM);c.application_fee=f.id;p.status='succeeded';p.amount_received=p.amount;p.latest_charge=c;return p},
  // The bank asked for its own verification step and the customer has not finished it.
  challenge(intentId){db.get(intentId).o.status='requires_action'},
  refund(intentId,cents,feeCents=0){const c=db.get(intentId).o.latest_charge;c.amount_refunded+=cents;c.refunded=c.amount_refunded===c.amount;get(c.application_fee,PLATFORM).amount_refunded+=feeCents},
  dispute(intentId,status){const {o:p,account}=db.get(intentId);p.latest_charge.disputed=true;const old=[...db.values()].find(x=>x.o.object==='dispute'&&x.o.payment_intent===intentId);if(old)old.o.status=status;else put({id:id('dp'),object:'dispute',livemode:false,payment_intent:intentId,status},account)}
 };
}
