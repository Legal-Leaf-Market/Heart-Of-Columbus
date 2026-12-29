// PRACTICE SITE. The real driver page and the real database rules, with invented people and a
// simulated payment provider. It never calls another service, so nothing here can move money.
import {createHash,randomBytes,randomUUID,scryptSync,timingSafeEqual} from 'node:crypto';
import {handlePay} from '../../mi-tierra/netlify/functions/hoc-pay.mjs';
import {makeStripeSandbox} from '../../mi-tierra/netlify/lib/hoc-pay.mjs';
import {makePayFlow} from '../../mi-tierra/netlify/lib/hoc-pay-flow.mjs';
import {MERCHANT_RPC,makeCookie} from './cookie.mjs';
import {stripeSimulator} from '../../mi-tierra/tests/fixtures/stripe-simulator.mjs';

const SHOP='practice-kitchen',ACCOUNT='acct_practice1',HOST='a0000000-0000-4000-8000-000000000009',TIP=500,METERS=7644;
const DRIVER_RPC=new Set(['mt_is_driver','mt_driver_jobs','mt_driver_operations','mt_driver_pnl','mt_driver_heartbeat','mt_driver_set_available','mt_driver_offer','mt_delivery_action','mt_driver_save_batch','mt_driver_log_mileage','mt_driver_void_mileage','mt_driver_gps_log','mt_driver_gps_void','mt_driver_add_expense','mt_driver_void_expense','mt_driver_set_minutes']);
const json=(status,data)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-robots-tag':'noindex, nofollow'}});
const digest=t=>createHash('sha256').update(t).digest('hex');
export function hashPassword(password,salt=randomBytes(16).toString('hex')){return salt+':'+scryptSync(password,salt,32).toString('hex')}
function passwordOk(password,saved){const [salt,want]=String(saved||'').split(':');const ok=!!want&&want.length===64,a=scryptSync(String(password),ok?salt:'none',32),b=ok?Buffer.from(want,'hex'):a;return timingSafeEqual(a,b)&&ok}

export function makePractice({pool,logins}){
 const types=new Map();
 async function tx(fn){const c=await pool.connect();try{await c.query('begin');const v=await fn(c);await c.query('commit');return v}catch(e){await c.query('rollback').catch(()=>{});throw e}finally{c.release()}}
 async function signature(name){
  if(!types.has(name)){const {rows}=await pool.query(`select proretset as many,coalesce(proargnames,'{}') as names,array(select format_type(t,null) from unnest(proargtypes) t) as types from pg_proc where pronamespace='public'::regnamespace and proname=$1`,[name]);if(rows.length!==1)throw Object.assign(Error('No such call'),{code:'42883'});types.set(name,rows[0])}
  return types.get(name);
 }
 // Runs one database function as that person, the same way the hosted sign in service would.
 async function rpc(role,who,name,args={}){
  const s=await signature(name),keys=Object.keys(args),values=[];
  const list=keys.map(k=>{const i=s.names.indexOf(k);if(i<0||!/^p_[a-z0-9_]+$/.test(k))throw Object.assign(Error('Unknown value'),{code:'42883'});const v=args[k];values.push(v!==null&&typeof v==='object'&&/^jsonb?$/.test(s.types[i])?JSON.stringify(v):v);return `${k}=>$${values.length}::${s.types[i]}`});
  return tx(async c=>{await c.query(`select set_config('request.jwt.claim.sub',$1,true)`,[who||'']);await c.query('set local role '+(role==='service'?'service_role':'authenticated'));
   const {rows}=await c.query(`select to_jsonb(public.${name}(${list.join(',')})) as v`,values);return s.many?rows.map(r=>r.v):rows[0]?.v??null});
 }
 const service=(name,args)=>rpc('service','',name,args),cookie=makeCookie({pool,rpc,service});
 async function issue(c,user){const pair={access_token:randomBytes(32).toString('base64url'),refresh_token:randomBytes(32).toString('base64url')};
  await c.query(`insert into practice.sessions values($1,$3,'access',now()+interval '1 hour'),($2,$3,'refresh',now()+interval '12 hours')`,[digest(pair.access_token),digest(pair.refresh_token),user]);return {...pair,token_type:'bearer',expires_in:3600}}
 async function signIn(email,password){
  const mail=String(email||'').trim().toLowerCase();if(mail.length>80||String(password||'').length>200)return null;
  const {rows:[f]}=await pool.query(`select count(*)::int n from practice.login_failures where email=$1 and at>now()-interval '15 minutes'`,[mail]);if(f.n>=10)return null;
  const good=passwordOk(password,Object.hasOwn(logins,mail)?logins[mail]:null),{rows:[u]}=await pool.query(`select u.id from auth.users u join practice.people p on p.user_id=u.id where u.email=$1`,[mail]);
  if(!good||!u){if(Object.hasOwn(logins,mail))await pool.query('insert into practice.login_failures(email) values($1)',[mail]);return null}
  return tx(c=>issue(c,u.id));
 }
 const refresh=token=>tx(async c=>{const {rows:[s]}=await c.query(`delete from practice.sessions where token_hash=$1 and kind='refresh' and expires_at>now() returning user_id`,[digest(String(token||''))]);return s?issue(c,s.user_id):null});
 async function person(req){const t=/^Bearer (\S+)$/.exec(req.headers.get('authorization')||'')?.[1];if(!t)return null;
  const {rows:[p]}=await pool.query(`select p.* from practice.sessions s join practice.people p on p.user_id=s.user_id where s.token_hash=$1 and s.kind='access' and s.expires_at>now()`,[digest(t)]);return p??null}

 // One paid practice order, made by the real checkout code against the simulated provider.
 async function newOrder(){
  const GUEST=randomUUID(),ADDRESS=randomUUID(),sim=stripeSimulator({accounts:[ACCOUNT],tag:randomBytes(6).toString('hex')}),base='https://records.practice.test';
  const {rows:[bound]}=await pool.query(`select 1 from mt_private.hoc_pay_accounts where merchant_id=$1 and revoked_at is null`,[SHOP]);
  if(!bound)await service('hoc_pay_bind_merchant',{p_actor:HOST,p_merchant:SHOP,p_platform:sim.PLATFORM,p_account:ACCOUNT});
  // A new invented customer each time, because the simulator forgets between requests.
  await tx(async c=>{await c.query(`insert into auth.users values($1::uuid,'guest-'||$1::text||'@practice.test',now())`,[GUEST]);await c.query(`insert into mt_private.hoc_pay_profiles(user_id,name,phone) values($1,'Practice Guest','+18125550188')`,[GUEST]);await c.query(`insert into mt_private.hoc_pay_addresses(id,user_id,label,address,city,zip) values($1,$2,'Home','12 Practice Lane','Columbus','47201')`,[ADDRESS,GUEST])});
  const env={HOC_PAY_SANDBOX_ENABLED:'true',MT_SUPABASE_URL:base,MT_SUPABASE_ANON_KEY:'practice',MT_SUPABASE_SERVICE_KEY:'practice',HOC_PAY_STRIPE_TEST_KEY:'rk_test_simulated',HOC_PAY_STRIPE_TEST_PUBLISHABLE_KEY:'pk_test_simulated',HOC_PAY_STRIPE_PLATFORM:sim.PLATFORM,MT_GOOGLE_ROUTES_KEY:'simulated'};
  const net=async(url,o)=>{const u=new URL(url);if(u.host==='routes.googleapis.com')return Response.json({routes:[{distanceMeters:METERS}]});if(u.origin!==base)return sim.fetchImpl(url,o);if(u.pathname==='/auth/v1/user')return Response.json({id:GUEST,email_confirmed_at:'2026-01-01'});
   try{const v=await service(u.pathname.split('/').pop(),JSON.parse(o.body));return v===null?new Response(null,{status:204}):Response.json(v)}catch{return Response.json({},{status:400})}};
  const api=async body=>{const r=await handlePay(new Request('https://practice.test/api/hoc-pay',{method:'POST',headers:{origin:'https://practice.test','content-type':'application/json',authorization:'Bearer practice'},body:JSON.stringify(body)}),{env:k=>env[k],fetchImpl:net}),v=await r.json();if(!r.ok)throw Error('Practice checkout stopped: '+v.error);return v};
  const flow=makePayFlow({store:service,stripe:makeStripeSandbox({secretKey:env.HOC_PAY_STRIPE_TEST_KEY,platformAccountId:sim.PLATFORM,fetchImpl:sim.fetchImpl})});
  const consentId=randomUUID(),setup=await flow.startCard({userId:GUEST,consentId,termsVersion:'sandbox-1'});sim.saveCard(setup.setupIntentId);await flow.finishCard({userId:GUEST,consentId});
  const {quote:q}=await api({action:'quote',quoteId:randomUUID(),merchant:SHOP,addressId:ADDRESS,cart:'sample-small'}),totalCents=q.total_cents+TIP,{orderId}=await api({action:'checkout',quoteId:q.quote_id,tipCents:TIP,totalCents});
  await api({action:'pay',orderId,consentId,totalCents});sim.confirm(sim.made('payment_intent').at(-1).id);if((await api({action:'check',orderId})).status!=='paid')throw Error('Practice payment did not finish');
  const {rows:[d]}=await pool.query('select status from public.mi_tierra_deliveries where order_id=$1',[orderId]);if(d.status==='new')await step(orderId,'accepted',0);await step(orderId,'ready',0);return orderId;
 }
 const step=(id,event,attempt,confirm=true)=>rpc('user',HOST,'mt_delivery_action',{p_id:id,p_event:event,p_attempt:attempt,p_reason:null,p_confirm:confirm});
 async function board(){
  const {rows:orders}=await pool.query(`select o.id,o.order_number,o.created_at,d.status,d.attempt,p.code as driver,d.driver_fee_cents,d.hoc_fee_cents,
   (select tip_cents from mt_private.hoc_pay_quotes q where q.order_id=o.id) tip_cents,
   (select p2.code from mt_private.driver_earnings e join practice.people p2 on p2.user_id=e.driver_id where e.order_id=o.id) paid_driver,
   (select e.driver_cents from mt_private.driver_earnings e where e.order_id=o.id) paid_fee_cents,
   (select coalesce(jsonb_object_agg(account,cents),'{}') from (select e.account,sum(e.cents) cents from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id where j.order_id=o.id group by 1 having sum(e.cents)<>0) x) ledger,
   (select coalesce(jsonb_agg(jsonb_build_object('driver',p3.code,'attempt',s.attempt,'at',s.seen_at) order by s.attempt,p3.code),'[]') from practice.offer_seen s join practice.people p3 on p3.user_id=s.driver_id where s.order_id=o.id) seen,d.events
   from public.mi_tierra_orders o join public.mi_tierra_deliveries d on d.order_id=o.id left join practice.people p on p.user_id=d.assigned_driver_id where o.merchant_id='${SHOP}' order by o.created_at desc limit 10`);
  const {rows:drivers}=await pool.query(`select p.code,coalesce(s.available and s.heartbeat_at>now()-interval '2 minutes',false) online,exists(select 1 from mt_private.driver_invited i where i.email=u.email) access from practice.people p join auth.users u on u.id=p.user_id left join mt_private.driver_presence s on s.driver_id=p.user_id where p.role='driver' order by p.code`);
  return {drivers,orders:orders.map(({events,...o})=>({...o,offered_at:(events||[]).filter(e=>['assigned','rescheduled'].includes(e.event)).map(e=>e.at)}))};
 }
 const HOST_ACTIONS={
  board:async()=>({}),new_order:async()=>({order:await newOrder()}),
  offer:async b=>{const {rows:[d]}=await pool.query('select status,attempt from public.mi_tierra_deliveries where order_id=$1::uuid',[b.id]);await step(b.id,d?.status==='returned'?'rescheduled':'assigned',d?.attempt);return {}},
  returned:async b=>{const {rows:[d]}=await pool.query('select attempt from public.mi_tierra_deliveries where order_id=$1::uuid',[b.id]);await step(b.id,'returned',d?.attempt);return {}},
  cancel:async b=>{const {rows:[d]}=await pool.query('select attempt from public.mi_tierra_deliveries where order_id=$1::uuid',[b.id]);await step(b.id,'cancelled',d?.attempt);return {}},
  remove_driver:async b=>{await pool.query(`delete from mt_private.driver_invited where email=(select u.email from auth.users u join practice.people p on p.user_id=u.id where p.code=$1 and p.role='driver')`,[b.code]);return {}},
  restore_driver:async b=>{await pool.query(`insert into mt_private.driver_invited(email) select u.email from auth.users u join practice.people p on p.user_id=u.id where p.code=$1 and p.role='driver' on conflict do nothing`,[b.code]);return {}}
 };
 return async function handle(req){
  const url=new URL(req.url),path=url.pathname,post=req.method==='POST';
  if(path==='/api/driver-config')return json(req.method==='GET'?200:405,req.method==='GET'?{enabled:true,supabaseUrl:url.origin,anonKey:'practice'}:{enabled:false});
  if(req.method==='GET'&&path==='/rest/v1/mi_tierra_orders'){
   try{const who=await person(req);if(!who)return json(401,{error:'Sign in first.'});const shop=/^eq\.([a-z0-9-]{1,80})$/.exec(url.searchParams.get('merchant_id')||'')?.[1];if(who.role!=='merchant'||!shop)return json(404,{error:'Not found.'});return json(200,await cookie.orders(who.user_id,shop))}catch(e){console.error(path,e.code||'',e.message);return json(503,{error:'Practice records did not answer.'})}
  }
  if(!post)return json(405,{error:'Method not allowed.'});
  const origin=req.headers.get('origin');if(origin&&origin!==url.origin)return json(403,{error:'Not allowed.'});
  const raw=await req.text();if(raw.length>20000)return json(413,{error:'Too large.'});let b;try{b=raw?JSON.parse(raw):{}}catch{}if(!b||typeof b!=='object'||Array.isArray(b))return json(400,{error:'Invalid request.'});
  try{
   if(path==='/auth/v1/token'){const kind=url.searchParams.get('grant_type'),pair=kind==='password'?await signIn(b.email,b.password):kind==='refresh_token'?await refresh(b.refresh_token):null;return pair?json(200,pair):json(400,{error:'invalid_grant'})}
   const who=await person(req);if(!who)return json(401,{error:'Sign in first.'});
   if(path==='/auth/v1/logout'){await pool.query('delete from practice.sessions where user_id=$1',[who.user_id]);return json(200,{})}
   if(path==='/api/practice/host'){if(who.role!=='host')return json(403,{error:'Host only.'});if(!Object.hasOwn(HOST_ACTIONS,b.action))return json(400,{error:'Invalid request.'});
    try{const extra=await HOST_ACTIONS[b.action](b);return json(200,{...extra,...await board()})}catch(e){console.error('host',b.action,e.code||'',e.message);return json(409,{error:'That step is not possible right now. Refresh and try again.'})}}
   if(path==='/api/merchant-delivery'||path==='/api/practice/cookie'){if(who.role!=='merchant')return json(403,{error:'Merchant only.'});const r=await (path==='/api/merchant-delivery'?cookie.delivery:cookie.act)(who.user_id,b);return json(r.status,r.body)}
   const name=/^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(path)?.[1],calls={driver:DRIVER_RPC,merchant:MERCHANT_RPC}[who.role];if(!name||!calls?.has(name))return json(404,{error:'Not found.'});
   const v=await rpc('user',who.user_id,name,b);
   if(name==='mt_driver_jobs')for(const j of v??[])if(j.delivery?.status==='assigned'&&!j.delivery.driver_accepted)await pool.query('insert into practice.offer_seen(order_id,attempt,driver_id) values($1,$2,$3) on conflict do nothing',[j.id,j.delivery.attempt,who.user_id]);
   return json(200,v);
  }catch(e){if(e.code==='42501')return json(403,{error:'Not allowed.'});if(e.code==='P0001'||/^(22|23|42)/.test(e.code||''))return json(400,{error:'That could not be done.'});console.error(path,e.code||'',e.message);return json(503,{error:'Practice records did not answer.'})}
 };
}
