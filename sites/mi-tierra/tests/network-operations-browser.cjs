// Mocked network operator acceptance; no live accounts, orders or costs.
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path');
const {readFileSync,existsSync}=require('node:fs'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..'),toml=readFileSync(path.join(root,'netlify.toml'),'utf8');
const csp=toml.match(/for = "\/network-operations\.html"[\s\S]*?Content-Security-Policy = "([^"]+)"/)[1],db=csp.match(/https:\/\/[\w.]+/)[0];
const types={'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.woff2':'font/woff2'};
async function main(){
 execFileSync(process.execPath,['build.mjs'],{cwd:root});
 const server=http.createServer((req,res)=>{
  const name=new URL(req.url,'http://x').pathname,file=path.join(root,'dist',name);
  if(!file.startsWith(path.join(root,'dist')+path.sep)||!existsSync(file)){res.writeHead(404).end();return}
  res.writeHead(200,{'content-type':types[path.extname(name)]||'application/octet-stream',...(name==='/network-operations.html'?{'content-security-policy':csp}:{})}).end(readFileSync(file));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:undefined);
  for(const width of [390,1280]){
   const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
   const page=await context.newPage(),errors=[],calls=[],costs=[];
   let allowed=false,failWrite=false;
   const recoveries=[{order_id:'order-recovery',order_number:42,merchant_name:'Mi Tierra',driver_id:'driver-revoked',driver_name:'Third driver',status:'picked_up',attempt:2,driver_authorized:false}];
   page.on('pageerror',err=>errors.push(err.message));
   page.on('console',msg=>{if(msg.type()==='error'&&msg.text().includes('Content Security Policy'))errors.push(msg.text())});
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url()),body=route.request().postDataJSON?.()??{};
    const json=(value,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},body:JSON.stringify(value)});
    if(u.pathname==='/api/driver-config')return json({enabled:true,supabaseUrl:db,anonKey:'synthetic'});
    if(u.origin===origin)return route.continue();
    if(u.origin!==db)return route.abort();
    if(route.request().method()==='OPTIONS')return json({});
    calls.push({path:u.pathname,body});
    if(u.pathname==='/auth/v1/token')return json({access_token:'access',refresh_token:'refresh',expires_in:3600});
    if(u.pathname==='/auth/v1/logout')return json({});
    if(u.pathname.endsWith('/hoc_is_network_operator'))return json(allowed);
    if(!allowed)return json({},403);
    if(u.pathname.endsWith('/hoc_network_report'))return json({merchants:[
     {merchant_id:'mi-tierra',name:'Mi Tierra',orders:1,active_orders:1,driver_cents:500,hoc_cents:100,cost_cents:0,off_ledger_orders:1,owes_now_cents:766,intake_enabled:false,pickup_configured:true,verified_staff:null},
     {merchant_id:'cookie-paradise',name:'Cookie Paradise',orders:2,active_orders:0,driver_cents:1500,tip_cents:500,hoc_cents:200,test_orders:3,cost_cents:0,intake_enabled:false,pickup_configured:false,verified_staff:0},
     {merchant_id:'apna-kitchen',name:'Apna Kitchen',orders:0,active_orders:0,driver_cents:0,hoc_cents:0,cost_cents:0,intake_enabled:false,pickup_configured:false,verified_staff:0}
    ].map(m=>({...m,cost_cents:costs.filter(c=>c.merchant_id===m.merchant_id&&c.mode==='real').reduce((t,c)=>t+c.cents,0),unclassified_cost_cents:0})),costs});
    if(u.pathname.endsWith('/hoc_driver_earnings_source'))return json({version:2,refundCosts:[],currency:'USD',basis:'earned_not_paid',sources:[
     {sourceId:'a',sourceRef:'hoc:delivery:a',entryDate:body.p_end,driverId:'driver-a',merchantId:'mi-tierra',driverFeeCents:500,driverTipCents:0,driverEarnedCents:500,hocEarnedCents:100,inLedger:false,merchantOwesCents:null,collectedCents:null,refundedBeforeCents:null},
     {sourceId:'b',driverFeeCents:750,driverTipCents:500,inLedger:true,merchantOwesCents:1350,collectedCents:0,refundedBeforeCents:0,sourceRef:'hoc:delivery:b',entryDate:body.p_end,driverId:'driver-b',merchantId:'cookie-paradise',driverEarnedCents:1250,hocEarnedCents:100},
     {sourceId:'c',driverFeeCents:750,driverTipCents:0,inLedger:true,merchantOwesCents:850,collectedCents:0,refundedBeforeCents:0,sourceRef:'hoc:delivery:c',entryDate:body.p_end,driverId:'driver-b',merchantId:'cookie-paradise',driverEarnedCents:750,hocEarnedCents:100}
    ],drivers:[{driver_id:'driver-a',display_name:'Jake',orders:1,fee_cents:500,tip_cents:0,earned_cents:500},{driver_id:'driver-b',display_name:'Second driver',orders:2,fee_cents:1500,tip_cents:500,earned_cents:2000}]});
    if(u.pathname.endsWith('/hoc_recovery_queue'))return json(recoveries);
    if(u.pathname.endsWith('/hoc_recover_to_counter')){
     assert.deepEqual(body,{p_id:'order-recovery',p_attempt:2,p_driver:'driver-revoked',p_status:'picked_up',p_reason:'driver_revoked',p_confirm:true});
     assert.equal(recoveries.length,1);recoveries.pop();return json({status:'returned',attempt:2});
    }
    if(u.pathname.endsWith('/hoc_network_add_cost')){
     if(!costs.some(c=>c.id===body.p_id))costs.push({id:body.p_id,merchant_id:body.p_merchant,day:body.p_day,category:body.p_category,cents:body.p_cents,mode:body.p_mode});
     if(failWrite){failWrite=false;return json({},502)}return json(true);
    }
    if(u.pathname.endsWith('/hoc_network_void_cost')){const i=costs.findIndex(c=>c.id===body.p_id);if(i>=0)costs.splice(i,1);return json(i>=0)}
    throw Error(u.pathname);
   });
   await page.goto(origin+'/network-operations.html');
   await page.locator('#login').waitFor();
   const signIn=async()=>{await page.getByLabel('Email').fill('operator@example.test');await page.getByLabel('Password').fill('synthetic-password');await page.getByRole('button',{name:'Sign in',exact:true}).click()};
   await signIn();await page.getByText('Sign-in failed or operator access is not approved.').waitFor();
   assert.ok(!calls.some(c=>c.path.endsWith('/hoc_network_report')));
   allowed=true;await signIn();await page.getByRole('heading',{name:'Cookie Paradise'}).waitFor();
   assert.equal(await page.locator('.metric').last().innerText(),'Network contribution\n$3.00');
   assert.match(await page.locator('.network-card',{hasText:'Cookie Paradise'}).innerText(),/Test deliveries, not counted\s+3/);assert.doesNotMatch(await page.locator('#merchants .network-card',{hasText:'Mi Tierra'}).first().innerText(),/Test deliveries/);
   assert.match(await page.locator('#driver-earnings').innerText(),/Second driver[\s\S]*\$15\.00 fees \+ \$5\.00 tips\s+\$20\.00/);assert.match(await page.locator('#totals').innerText(),/Owed to drivers, tips included\s+\$25\.00[\s\S]*Tips in that total\s+\$5\.00/);assert.match(await page.locator('#merchants').innerText(),/Shop owes now, driver pay included\s+\$7\.66\s+Deliveries not in the ledger\s+1/);
   const recovery=page.getByRole('button',{name:'Confirm physical return'});
   assert.equal(await recovery.isDisabled(),true);
   await page.getByLabel('Recovery reason').selectOption('driver_revoked');
   page.once('dialog',d=>d.dismiss());await recovery.click();
   assert.ok(!calls.some(c=>c.path.endsWith('/hoc_recover_to_counter')));
   page.once('dialog',d=>d.accept());await recovery.click();
   await page.getByText('No claimed deliveries requiring review.',{exact:true}).waitFor();
   assert.equal(calls.filter(c=>c.path.endsWith('/hoc_recover_to_counter')).length,1);
   const download=page.waitForEvent('download');await page.getByRole('button',{name:'Export Crossroads Books source data'}).click();
   const file=await download;const data=JSON.parse(readFileSync(await file.path(),'utf8'));
   assert.equal(data.basis,'earned_not_paid');assert.equal(data.sources.length,3);
   assert.equal(data.sources.reduce((n,s)=>n+s.driverEarnedCents,0),2500);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.getByLabel('Amount ($)').fill('1.25');assert.equal(await page.getByLabel('Real or test').inputValue(),'');await page.getByRole('button',{name:'Record cost'}).click();assert.ok(!calls.some(c=>c.path.endsWith('/hoc_network_add_cost')),'no cost is saved without a choice');await page.getByLabel('Real or test').selectOption('real');failWrite=true;
   await page.getByRole('button',{name:'Record cost'}).click();await page.getByText('Refresh the report before continuing.',{exact:false}).waitFor();
   await page.getByRole('button',{name:'Refresh report'}).click();await page.getByRole('heading',{name:'Recorded HOC costs'}).waitFor();
   await page.getByRole('button',{name:'Record cost'}).click();
   await page.locator('.metric:last-child strong').filter({hasText:/^\$1\.75$/}).waitFor();
   const writes=calls.filter(c=>c.path.endsWith('/hoc_network_add_cost'));assert.equal(writes.length,2);assert.equal(writes[0].body.p_id,writes[1].body.p_id);assert.equal(writes[1].body.p_mode,'real');assert.equal(costs.length,1);
   page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Void',exact:true}).click();await page.locator('.metric:last-child strong').filter({hasText:/^\$3\.00$/}).waitFor();
   allowed=false;await page.getByRole('button',{name:'Refresh report'}).click();await page.locator('#login').waitFor();
   assert.equal(await page.locator('#report').isVisible(),false);assert.equal(await page.locator('#merchants').textContent(),'');assert.equal(await page.locator('#driver-earnings').textContent(),'');assert.equal(await page.locator('#recovery-queue').textContent(),'');assert.deepEqual(errors,[]);
   await context.close();console.log('PASS: operator permission, report, cost retry, void, revocation and layout at '+width+'px');
  }
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
}
main().catch(e=>{console.error(e);process.exitCode=1});

