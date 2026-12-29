// The merchant tablet with signed payment proof, in a real browser with invented data. Nothing leaves it.
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),{readFileSync,existsSync}=require('node:fs'),{chromium}=require('playwright');
const root=path.join(__dirname,'../dist'),types={'.html':'text/html','.mjs':'text/javascript','.css':'text/css'},db='https://synthetic.example.test';
module.exports=async()=>{
 const server=http.createServer((q,r)=>{const f=path.join(root,new URL(q.url,'http://x').pathname);if(!f.startsWith(root+path.sep)||!existsSync(f))return r.writeHead(404).end();r.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream'}).end(readFileSync(f))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;let browser;
 try{browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:undefined);
 for(const width of [390,1280]){
  const context=await browser.newContext({viewport:{width,height:844}}),page=await context.newPage(),errors=[],sent=[];page.on('pageerror',e=>errors.push(e.message));
  let rows=[],checkouts={orders:{},attention:[]};const c={code:'HOC-0123456789AB',food_cents:2700,discount_cents:300,tax_cents:189,driver_fee_cents:1050,hoc_fee_cents:100,tip_cents:500,total_cents:4539,expires_at:new Date(Date.now()+72e5).toISOString(),paid:false,hold:null,review:null,refunded_cents:0};
  const d={address:'1 Test St',city:'Columbus',zip:'47201',driver_fee_cents:1050,hoc_fee_cents:100,status:'accepted',attempt:0,payment_status:'awaiting'};
  await context.route('**/*',async route=>{const u=new URL(route.request().url()),json=(v,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},body:JSON.stringify(v)}),body=()=>route.request().postDataJSON();
   if(u.pathname==='/api/driver-config')return json({enabled:true,supabaseUrl:db,anonKey:'fake'});
   if(u.pathname==='/api/merchant-delivery'){sent.push(body());if(body().action==='submit'){rows=[{id:'order-1',status:'accepted',order_number:7,external_ref:'D12',customer_name:'Test',customer_phone:'+18125550190',pickup_time:new Date().toISOString(),subtotal_cents:2700,mi_tierra_deliveries:d}];checkouts.orders['order-1']=c}return json({ok:true,orderNumber:7,miles:4.75,driverFeeCents:1050,hocFeeCents:100,totalFeeCents:1150})}
   if(u.origin===origin)return route.continue();if(u.origin!==db)return route.abort();if(route.request().method()==='OPTIONS')return json({});
   if(u.pathname==='/auth/v1/token')return json({access_token:'test',refresh_token:'test',expires_in:3600});if(u.pathname.endsWith('/hoc_staff_for'))return json(true);
   if(u.pathname.endsWith('/hoc_merchant_config'))return json({name:'Cookie Paradise',driver_online:true,intake_enabled:true,price_version:'v2',payment_proof:'signed'});
   if(u.pathname.endsWith('/hoc_merchant_checkouts'))return json(checkouts);if(u.pathname.endsWith('/mi_tierra_orders'))return json(rows);return json({},500)});
  await page.goto(origin+'/merchant-tablet.html?merchant=cookie-paradise');await page.getByLabel('Email').fill('test@example.test');await page.getByLabel('Password').fill('test-password');await page.getByRole('button',{name:'Sign in'}).click();
  await page.getByLabel('Driver tip ($)').waitFor();
  for(const [k,v] of Object.entries({externalRef:'D12',subtotal:'27.00',discount:'3.00',tax:'1.89',tip:'five',customerName:'Test',customerPhone:'+18125550190',deliveryAddress:'1 Test St',deliveryCity:'Columbus',deliveryZip:'47201',pickupTime:'2027-01-05T12:00'}))await page.locator(`#intake [name=${k}]`).fill(v);
  await page.locator('#quote-button').click();await page.locator('#quote').getByText('as dollars and cents',{exact:false}).waitFor();assert.equal(sent.length,0);
  await page.getByLabel('Driver tip ($)').fill('5.00');await page.locator('#quote-button').click();await page.locator('#quote').getByText('Customer total $45.39',{exact:false}).waitFor();await page.locator('#submit').click();
  const card=page.locator('.ticket');await card.getByText('HOC driver delivery fee HOC-0123456789AB · $10.50').waitFor();await card.getByText('HOC software fee HOC-0123456789AB · $1.00').waitFor();await card.getByText('Driver tip HOC-0123456789AB · $5.00').waitFor();
  const s=sent.at(-1);assert.deepEqual([s.action,s.subtotalCents,s.discountCents,s.taxCents,s.tipCents,s.confirmedDeliveryFeeCents,s.confirmedTotalCents],['submit',2700,300,189,500,1150,4539]);
  assert.equal(await page.getByText('Nobody can mark it paid by hand',{exact:false}).isVisible(),true);assert.equal(await page.getByText('Payment is confirmed separately',{exact:false}).isVisible(),false);
  assert.equal(await page.getByText('Turn off tax',{exact:false}).count(),0);await card.getByText('The total tax in Shopify must be $1.89',{exact:false}).waitFor();
  const ready=card.getByRole('button',{name:'Ready for pickup'});assert.equal(await ready.isDisabled(),true);assert.equal(await card.getByText('Confirm paid').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  Object.assign(c,{paid:true});d.payment_status='confirmed';await card.getByText('Confirmed by signed Shopify notices',{exact:false}).waitFor({timeout:9000});assert.equal(await ready.isDisabled(),false);await card.getByText('Payment · '+c.code).waitFor();
  Object.assign(c,{hold:'refunded',refunded_cents:1150});checkouts.attention=[{code:c.code,total_cents:3389,reason:'refund_due'}];await card.getByText('Do not send this order out',{exact:false}).waitFor({timeout:9000});assert.equal(await ready.isDisabled(),true);await page.locator('#attention').getByText('Refund the customer in Shopify',{exact:false}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);await context.close();console.log('PASS merchant tablet with signed payment proof '+width+'px');
 }}finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
};
