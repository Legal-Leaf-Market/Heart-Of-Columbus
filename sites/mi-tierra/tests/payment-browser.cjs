// Synthetic external merchant tablet and Mi Tierra dashboard UI tests: no live service or account.
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path');
const {readFileSync,existsSync}=require('node:fs'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..'),types={'.html':'text/html','.mjs':'text/javascript','.css':'text/css'};
(async()=>{
 execFileSync(process.execPath,['build.mjs'],{cwd:root});
 const server=http.createServer((req,res)=>{const f=path.join(root,'dist',new URL(req.url,'http://x').pathname);if(!f.startsWith(path.join(root,'dist')+path.sep)||!existsSync(f))return res.writeHead(404).end();res.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream'}).end(readFileSync(f))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port,db='https://synthetic.example.test';let browser;
 try{browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:undefined);
 for(const dashboard of [false,true])for(const width of [390,1280]){
 const context=await browser.newContext({viewport:{width,height:844}}),page=await context.newPage(),calls=[],errors=[];
 const d={address:'1 Test St',city:'Columbus',zip:'47201',driver_fee_cents:500,hoc_fee_cents:100,status:'accepted',attempt:0,payment_status:'awaiting'};
 const row={id:'test-id',status:'accepted',order_items:[{qty:1,name:'Test item'}],order_number:1,external_ref:'TEST',customer_name:'Test',customer_phone:'+18125550190',pickup_time:new Date().toISOString(),subtotal_cents:2000,mi_tierra_deliveries:d};
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/*',async route=>{const u=new URL(route.request().url()),b=route.request().postDataJSON?.()??{},json=v=>route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},body:JSON.stringify(v)});
 if(u.pathname==='/api/catering-config')return json({enabled:false});
 if(u.pathname==='/api/driver-config'||u.pathname==='/api/pickup')return json({enabled:true,supabaseUrl:db,anonKey:'fake'});
 if(u.origin===origin)return route.continue();if(u.origin!==db)return route.abort();
 if(route.request().method()==='OPTIONS')return json({});
 if(u.pathname==='/auth/v1/token')return json({access_token:'test',refresh_token:'test',expires_in:3600});
 if(u.pathname.endsWith('/hoc_staff_for')){assert.equal(dashboard,false);return json(true)}
 if(u.pathname.endsWith('/mt_is_staff')){assert.equal(dashboard,true);return json(true)}
 if(u.pathname.endsWith('/mt_driver_presence'))return json(true);
 if(u.pathname.endsWith('/hoc_merchant_config'))return json({name:'Cookie Paradise',driver_online:true,intake_enabled:true});
 if(u.pathname.endsWith('/mi_tierra_orders')){if(!dashboard)assert.equal(u.searchParams.get('merchant_id'),'eq.cookie-paradise');return json([row])}
 if(u.pathname.endsWith('/hoc_payment_action')){calls.push(b);if(b.p_action==='link_sent')d.payment_status='link_sent';else Object.assign(d,{payment_status:'confirmed',payment_total_cents:b.p_total_cents,payment_provider:b.p_provider,payment_reference:b.p_reference});return json({payment_status:d.payment_status})}
 if(u.pathname.endsWith('/mt_delivery_action')){assert.equal(d.payment_status,'confirmed');d.status=b.p_event;return json(true)}
 throw Error(u.pathname)});
 await page.goto(origin+(dashboard?'/dashboard.html':'/merchant-tablet.html?merchant=cookie-paradise'));
 await page.getByLabel('Email').fill('test@example.test');await page.getByLabel('Password').fill('test-password');await page.getByRole('button',{name:'Sign in'}).click();
 const ready=page.getByRole('button',{name:dashboard?'Mark ready':'Ready for pickup',exact:true});await page.getByText('Awaiting payment / Pendiente de pago',{exact:true}).waitFor();if(dashboard)assert.equal(await ready.count(),0);else assert.ok(await ready.isDisabled());
 await page.getByRole('button',{name:'Mark payment link sent',exact:false}).click();await page.getByText('Payment link sent / Enlace enviado',{exact:true}).waitFor();
 await page.getByText('Verify paid receipt / Confirmar pago').click();
 await page.locator('[name=provider]').selectOption(dashboard?'other-pos':'shopify');await page.locator('[name=reference]').fill('TEST-RECEIPT');await page.locator('[name=total]').fill('26.00');await page.locator('[name=fee]').fill('5.00');await page.locator('[name=verified]').check();await page.getByRole('button',{name:'Confirm paid / Confirmar pago'}).click();
 await page.locator('.payment-form [role=status]').getByText('Verify the merchant receipt',{exact:false}).waitFor();assert.equal(calls.length,1);
 await page.locator('[name=fee]').fill('6.00');await page.getByRole('button',{name:'Confirm paid / Confirmar pago'}).click();
 await page.getByText('Payment confirmed / Pago confirmado',{exact:true}).waitFor();assert.equal(calls.length,2);assert.equal(calls[1].p_delivery_cents,600);assert.equal(await ready.isDisabled(),false);
 await ready.click();await page.getByRole('button',{name:'Dispatch to drivers',exact:true}).click();
 if(dashboard)await page.getByText('Delivery · Offer sent to drivers',{exact:false}).waitFor();else await page.getByRole('heading',{name:'#1 · TEST · assigned'}).waitFor();assert.equal(d.status,'assigned');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);await context.close();console.log('PASS '+(dashboard?'Mi Tierra dashboard':'external merchant tablet')+' payment flow '+width+'px');
 }
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
})()
// The trusted CI job runs this file, so the HOC Pay page test runs from here.
.then(()=>require('./hoc-pay-browser.cjs')())
.then(()=>require('./merchant-checkout-browser.cjs')())
.catch(e=>{console.error(e);process.exitCode=1});
