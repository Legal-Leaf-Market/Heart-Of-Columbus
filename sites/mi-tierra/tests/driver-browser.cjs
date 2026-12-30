// Real browser workflows for the published driver page. Serves dist/ with the production
// headers from netlify.toml and answers database calls from an in-memory fixture, so no
// live account, order or payment is involved. Needs Playwright on NODE_PATH.
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),{readFileSync,existsSync}=require('node:fs'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..'),shots=process.env.HOC_SHOTS,toml=readFileSync(path.join(root,'netlify.toml'),'utf8');
const csp=toml.match(/for = "\/driver\.html"[\s\S]*?Content-Security-Policy = "([^"]+)"/)[1],db=csp.match(/https:\/\/[\w.]+/)[0];
const types={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.png':'image/png','.woff2':'font/woff2','.webmanifest':'application/manifest+json'};
const json=(route,body,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},body:JSON.stringify(body)});
// Ten seconds and about 200 metres between fixes.
const scriptedGps=()=>{let send;const start=Date.now();window.fix=(i,accuracy=5)=>send({coords:{latitude:39.2+i*.0018,longitude:-85.92,accuracy},timestamp:start+i*10000});Object.defineProperty(navigator,'geolocation',{value:{watchPosition:success=>{send=success;return 1},clearWatch(){}}})};
let passed=0;const ok=name=>{passed++;console.log('PASS:',name)};

(async()=>{
 execFileSync(process.execPath,['build.mjs'],{cwd:root});
 const {createTrainingSession:createSim}=await import('./fixtures/driver-sim.mjs');
 const server=http.createServer((req,res)=>{
  const name=new URL(req.url,'http://x').pathname,file=path.join(root,'dist',name);
  if(!file.startsWith(path.join(root,'dist')+path.sep)||!path.extname(name)||!existsSync(file)){res.writeHead(404).end();return}
  res.writeHead(200,{'content-type':types[path.extname(name)]??'application/octet-stream',...(name==='/driver.html'?{'content-security-policy':csp}:{})}).end(readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:undefined);
 async function open({width=390,height=844,driver=true,query='',init,geo=true,userAgent,before}={}){
  const access={driver};
  const context=await browser.newContext({...(userAgent?{userAgent}:{}),viewport:{width,height},hasTouch:width<800,isMobile:width<800,deviceScaleFactor:shots?2:1,serviceWorkers:'block',timezoneId:'America/Indiana/Indianapolis',permissions:geo?['geolocation']:[],acceptDownloads:true});
  context.setDefaultTimeout(8000);
  const page=await context.newPage(),sim=createSim(),state={down:false,deny:false,calls:[],errors:[],stray:[]};
  page.on('pageerror',error=>state.errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error'&&/Content Security Policy|Uncaught/i.test(message.text()))state.errors.push(message.text())});
  if(before)await before(context);
  if(init)await page.addInitScript(init);
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.pathname==='/api/driver-config')return json(route,{enabled:true,supabaseUrl:db,anonKey:'test-anon'});
   if(url.origin===origin||url.protocol==='blob:')return route.continue();
   if(url.origin!==db){state.stray.push(url.href);return route.abort()}
   if(request.method()==='OPTIONS')return json(route,{});
   state.calls.push({path:url.pathname,body:request.postData()??''});
   if(state.down)return route.abort('internetdisconnected');
   if(url.pathname==='/auth/v1/token')return JSON.parse(request.postData()).password==='wrong'?json(route,{},400):json(route,{access_token:'access-'+state.calls.length,refresh_token:'refresh-'+state.calls.length,expires_in:3600});
   if(url.pathname==='/auth/v1/logout')return json(route,{});
   if(url.pathname.endsWith('/mt_is_driver'))return json(route,access.driver);
   if(state.deny)return json(route,{},403);
   try{return json(route,await sim.request(url.pathname,{body:request.postData()}))}catch(error){return json(route,{message:error.message},400)}
  });
  await page.goto(origin+'/driver.html'+query);
  await page.locator('#login-view').waitFor();
  const rpcs=name=>state.calls.filter(call=>call.path.endsWith('/'+name));
  const button=name=>page.getByRole('button',{name,exact:true});
  const sheet=name=>page.locator('#sheet').getByRole('button',{name,exact:true}).click();
  const tab=name=>page.locator('#tabs').getByRole('button',{name,exact:true}).click();
  const signIn=async(password='right')=>{await page.fill('#email','driver@example.test');await page.fill('#password',password);await button('Sign in').click()};
  const start=async()=>{await signIn();await page.getByRole('heading',{name:'Ready to drive?'}).waitFor()};
  const shot=async name=>{if(shots){await page.waitForTimeout(350);await page.screenshot({path:path.join(shots,name+'.png'),fullPage:false})}};
  return {access,context,page,sim,state,rpcs,button,sheet,tab,signIn,start,shot,poll:()=>page.evaluate(()=>window.dispatchEvent(new Event('online')))};
 }
 const clean=t=>{assert.deepEqual(t.state.errors,[]);assert.deepEqual(t.state.stray,[])};
 try{
  { // Training is gone, whatever the address says.
   const t=await open({query:'?mode=training&native=1'});
   assert.equal(await t.page.locator('#workspace').isVisible(),false);assert.equal(await t.page.locator('#tabs').isVisible(),false);
   assert.doesNotMatch(await t.page.content(),/training|fictional|simulat/i);assert.equal(t.state.calls.length,0);
   assert.equal((await t.context.request.get(origin+'/app/driver-training.mjs')).status(),404);
   await t.shot('login');clean(t);await t.context.close();ok('old training link shows only the sign-in page');
  }
  { // Only the driver role gets in; a merchant account never reaches an order query.
   const t=await open({driver:false});await t.signIn();await t.page.getByText('Sign-in failed.').waitFor();
   assert.equal(await t.page.locator('#workspace').isVisible(),false);assert.equal(t.rpcs('mt_driver_jobs').length,0);
   clean(t);await t.context.close();
   const w=await open();await w.signIn('wrong');await w.page.getByText('Sign-in failed.').waitFor();assert.equal(w.state.calls.length,1);assert.equal(await w.page.inputValue('#password'),'');
   await w.context.close();ok('merchant accounts and wrong passwords are refused before any order query');
  }
  { // The driver sees the tip in every total, and is never promised one that is not there.
   const t=await open(),{page,sim,button,sheet,tab}=t;await t.start();await button('Go online').click();await page.getByRole('heading',{name:'Waiting for orders'}).waitFor();
   sim.addOffer('mi-tierra',{tipCents:500});await t.poll();const pay=page.locator('.order .pay');await pay.waitFor();
   const [fee]=(await sim.request('/rest/v1/rpc/mt_driver_jobs')).map(j=>j.delivery.driver_fee_cents),usd=c=>'$'+(c/100).toFixed(2),total=usd(fee+500);
   assert.equal(await pay.innerText(),`${total}\n${usd(fee)} delivery + $5.00 tip`);await t.shot('tip-offer');
   await button('Accept order').click();await button('I have the order').click();await sheet('Yes, I have it');assert.match(await pay.innerText(),new RegExp('^\\'+total));
   await button('Delivered').click();assert.ok((await page.locator('#sheet').innerText()).includes(`adds ${total} to today`));await sheet('Yes, delivered');await page.locator('#today-pay',{hasText:total}).waitFor();
   await tab('Earnings');await page.locator('#sum',{hasText:'Tips in that total'}).waitFor();assert.match(await page.locator('#sum').innerText(),new RegExp(`Pay earned, tips included\\s+\\${total}\\s+Tips in that total\\s+\\$5\\.00`));assert.equal(await page.locator('#takehome').innerText(),total);await t.shot('tip-earnings');
   const [file]=await Promise.all([page.waitForEvent('download'),button('Daily CSV').click()]);assert.ok(readFileSync(await file.path(),'utf8').includes(`,1,${total.slice(1)},5.00,`));
   await tab('Drive');sim.addOffer('mi-tierra');await t.poll();await pay.waitFor();assert.equal(await pay.innerText(),`${usd(fee)}\nyour delivery pay`);
   clean(t);await t.context.close();ok('tips show in the offer, order, today and earnings; no tip, no promise');
  }
  { // A test order is labelled at every step and never joins real pay.
   const t=await open(),{page,sim,button,sheet,tab}=t;await t.start();await button('Go online').click();await page.getByRole('heading',{name:'Waiting for orders'}).waitFor();
   sim.addOffer('mi-tierra',{tipCents:500,test:true});await t.poll();const label=page.locator('.order .kicker');await label.waitFor();assert.match(await label.innerText(),/TEST ORDER, NO REAL PAY/i);await t.shot('test-offer');
   await button('Accept order').click();await button('I have the order').click();await sheet('Yes, I have it');assert.match(await label.innerText(),/TEST, NO REAL PAY/i);
   await button('Delivered').click();const text=await page.locator('#sheet').innerText();assert.match(text,/This is a test order\. It adds no real pay\./);assert.doesNotMatch(text,/to today/);await sheet('Yes, delivered');await label.waitFor({state:'detached'});assert.equal(await page.locator('#today-pay').innerText(),'$0.00');
   await tab('Earnings');await page.locator('#test-lines',{hasText:'Test deliveries'}).waitFor();assert.match(await page.locator('#test-work').innerText(),/Test work, not real pay[\s\S]*Test deliveries\s+1/);assert.equal(await page.locator('#e-orders').innerText(),'0');assert.equal(await page.locator('#takehome').innerText(),'$0.00');await t.shot('test-earnings');
   clean(t);await t.context.close();ok('test orders are labelled at every step and never count as pay');
  }
  { // A full shift.
   const t=await open({init:scriptedGps}),{page,sim,button,sheet,tab}=t;await t.start();await t.shot('drive-offline');
   await button('Go online').click();await page.getByRole('heading',{name:'Waiting for orders'}).waitFor();await t.shot('drive-online');
   const first=sim.addOffer('cookie-paradise'),second=sim.addOffer('zwanzigz-pizza-and-brewing');await t.poll();
   await page.getByRole('heading',{name:'2 orders waiting'}).waitFor();
   const offer=page.locator('.offer').first();assert.match(await offer.innerText(),/Cookie Paradise[\s\S]*\$7\.50[\s\S]*Pick up[\s\S]*Drop off, 3\.7 mi/);await t.shot('offer');
   assert.equal(await button('I have the order').count(),0);
   await offer.getByRole('button',{name:'Accept order'}).click();await page.getByRole('heading',{name:'Pick up at Cookie Paradise'}).waitFor();
   await page.locator('.offer').getByRole('button',{name:'Accept order'}).click();await page.locator('.next').waitFor();
   const order=page.locator('#jobs > .order');
   assert.match(await order.innerText(),/Cookie Paradise has the order/);
   assert.equal(new URL(await order.getByRole('link',{name:'Navigate to pickup'}).getAttribute('href')).searchParams.get('destination'),'Cookie Paradise · fictional pickup');
   await order.getByRole('button',{name:'Add to route'}).click();await page.locator('#route-list li').waitFor();
   await page.locator('.next summary').click();await page.locator('.next').getByRole('button',{name:'Add to route'}).click();await page.locator('#route-list li').nth(1).waitFor();
   await page.getByRole('button',{name:'Move order SIM-002 earlier'}).click();await page.locator('#jobs > .order').getByRole('heading',{name:'Pick up at ZwanzigZ Pizza & Brewing'}).waitFor();
   assert.deepEqual(JSON.parse(t.rpcs('mt_driver_save_batch').at(-1).body).p_ids,[second,first]);await t.shot('route');
   await page.getByRole('button',{name:'Move order SIM-001 earlier'}).click();await order.getByRole('heading',{name:'Pick up at Cookie Paradise'}).waitFor();
   // Custody changes only after an explicit yes.
   await order.getByRole('button',{name:'I have the order'}).click();await sheet('Not yet');assert.equal(t.rpcs('mt_delivery_action').length,0);
   await order.getByRole('button',{name:'I have the order'}).click();await sheet('Yes, I have it');await order.getByRole('heading',{name:'Deliver to Training customer'}).waitFor();
   assert.match(await order.innerText(),/You have the order\.[\s\S]*Navigate to customer/);await t.shot('dropoff');
   await order.getByRole('button',{name:'Delivered'}).click();await sheet('Yes, delivered');await order.getByRole('heading',{name:'Pick up at ZwanzigZ'}).waitFor();
   assert.deepEqual(JSON.parse(t.rpcs('mt_delivery_action').at(-1).body),{p_id:first,p_event:'handed_off',p_attempt:1,p_reason:null,p_confirm:true});
   assert.equal(await page.locator('#today-pay').innerText(),'$7.50');
   ok('two orders: accept, route order, custody and delivery');
   await order.getByRole('button',{name:'I have the order'}).click();await sheet('Yes, I have it');await order.getByRole('button',{name:'Could not deliver'}).click();
   await sheet('Start the return');await page.getByText('Choose a reason.').waitFor();await t.shot('failed-sheet');
   await page.getByText('Recipient unavailable').click();await sheet('Start the return');await order.getByRole('heading',{name:'Return to ZwanzigZ'}).waitFor();
   assert.equal(await order.getByRole('button',{name:'Delivered'}).count(),0);await t.shot('return');
   sim.returnToCounter(second);await t.poll();await page.getByRole('heading',{name:'Waiting for orders'}).waitFor();
   assert.equal(await page.locator('#today-pay').innerText(),'$7.50');
   sim.addOffer('mi-tierra');await t.poll();await button('Decline').click();await sheet('Decline and go offline');await page.getByRole('heading',{name:'Ready to drive?'}).waitFor();
   assert.equal(await page.locator('.order').count(),0);ok('failed delivery returns with no pay; decline goes offline');
   // Earnings.
   await tab('Earnings');await page.getByText('Log miles to include').waitFor();assert.equal(await page.locator('#takehome').innerText(),'$7.50');
   await button('Log hours').click();await page.fill('#hours-input','25');assert.equal(await page.locator('#sheet input[name=side]:checked').count(),0,'nothing is chosen for the driver');await sheet('Save hours');await page.getByText('Choose real or test.').waitFor();await page.locator('#sheet').getByLabel('Real deliveries').check();await page.fill('#hours-input','25');await sheet('Save hours');await page.getByText('Enter 0 to 24 hours.').waitFor();await page.fill('#hours-input','1.5');await sheet('Save hours');
   await page.locator('#e-hours',{hasText:'1.5'}).waitFor();assert.equal(await page.locator('#e-per-hour').innerText(),'$5.00');
   await button('Add expense').click();await page.locator('#sheet').getByLabel('Real deliveries').check();await page.fill('#expense-amount','2.25');await page.selectOption('#expense-category','parking');await sheet('Save expense');await page.locator('#takehome',{hasText:'$5.25'}).waitFor();
   assert.match(await page.locator('[data-view=earnings]').innerText(),/not a payout/);
   await button('Week').click();await page.getByText('Estimated take-home, week to date').waitFor();await page.locator('#takehome',{hasText:'$5.25'}).waitFor();
   await page.getByText('Full profit and loss').click();assert.match(await page.locator('#pnl-cash').innerText(),/Left after recorded expenses\s+\$5\.25/);
   const [file]=await Promise.all([page.waitForEvent('download'),button('Period P&L CSV').click()]);assert.match(readFileSync(await file.path(),'utf8'),/Normalized driver profit,5\.25/);
   await button('Day').click();await page.locator('#takehome',{hasText:'$5.25'}).waitFor();await page.getByText('Full profit and loss').click();await t.shot('earnings');
   ok('earnings estimate, hours, expense, period and export');
   // GPS: reviewed total only, one method per day.
   await tab('Mileage');await button('Start tracking').click();await page.evaluate(()=>window.fix(0));await page.locator('#tracker[data-state=good]').waitFor();
   for(let i=1;i<=10;i++)await page.evaluate(i=>window.fix(i),i);
   assert.equal(await page.locator('#gps-miles').innerText(),'1.2');
   await page.evaluate(()=>window.fix(11,80));await page.locator('#tracker[data-state=weak]').waitFor();assert.equal(await page.locator('#gps-miles').innerText(),'1.2');await page.evaluate(()=>window.fix(10.2));await page.locator('#tracker[data-state=good]').waitFor();await t.shot('gps-tracking');
   await tab('Drive');await page.locator('#gps-shortcut').click();await button('Stop and review').click();await t.shot('gps-review');
   await page.fill('#gps-reviewed','4.2');await button('Save miles').click();await page.getByText('Choose real or test.').waitFor();assert.equal(t.rpcs('mt_driver_gps_log').length,0);await page.locator('#gps-review').getByLabel('Real deliveries').check();await button('Save miles').click();await page.locator('#mileage-list',{hasText:'4.2 mi'}).waitFor();
   const saved=t.rpcs('mt_driver_gps_log');assert.equal(saved.length,1);assert.deepEqual(Object.keys(JSON.parse(saved[0].body)).sort(),['p_day','p_id','p_miles','p_mode']);assert.equal(JSON.parse(saved[0].body).p_mode,'real');
   for(const call of t.state.calls)assert.doesNotMatch(call.body,/39\.2|85\.92|latitude|longitude/);
   await page.fill('[name=start]','100');await page.fill('[name=end]','110');await page.locator('#mileage-form').getByLabel('Real deliveries').check();await button('Save readings').click();await page.getByText('cannot be combined on one day').waitFor();assert.equal(t.rpcs('mt_driver_log_mileage').length,0);
   await page.getByRole('button',{name:'Remove 4.2 mi'}).click();await sheet('Remove');await page.getByText('No miles logged today.').waitFor();
   await button('Save readings').click();await page.locator('#mileage-list',{hasText:'10.0 mi'}).waitFor();await t.shot('mileage');
   await tab('Earnings');await page.locator('#takehome',{hasText:'$1.19'}).waitFor();
   ok('GPS sends only the reviewed total; GPS and odometer never mix');
   await button('Settings and help').click();await t.shot('settings');await button('Sign out').click();await sheet('Sign out');await page.locator('#login-view').waitFor();
   assert.equal(JSON.parse(t.rpcs('mt_driver_set_available').at(-1).body).p_available,false);
   assert.equal(await page.locator('#remember-row').isVisible(),false);assert.equal(await page.locator('#unlock').isVisible(),false);
   assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie]),[0,0,'']);
   clean(t);await t.context.close();ok('sign out goes offline and stores nothing');
  }
  { // Losing the connection, then losing access.
   const t=await open(),{page,sim,button,sheet}=t;await t.start();await button('Go online').click();await page.getByRole('heading',{name:'Waiting for orders'}).waitFor();
   sim.addOffer('cookie-paradise');await t.poll();await button('Accept order').click();await button('I have the order').click();await sheet('Yes, I have it');await button('Delivered').waitFor();
   sim.addOffer('mi-tierra');await t.poll();await page.locator('.offer').waitFor();
   t.state.down=true;await t.poll();await page.getByText('No connection. Last updated').waitFor();
   assert.match(await page.locator('#jobs .address').innerText(),/Fictional drop-off/);assert.equal(await page.locator('.offer').count(),0);assert.equal(await button('Delivered').isDisabled(),true);assert.equal(await button('Go offline').isDisabled(),true);await t.shot('no-connection');
   t.state.down=false;await t.poll();await page.locator('#banner').waitFor({state:'hidden'});assert.equal(await button('Delivered').isDisabled(),false);
   t.state.deny=true;await t.poll();await page.getByText('Your session ended.').waitFor();
   assert.equal(await page.locator('.order').count(),0);assert.doesNotMatch(await page.locator('#workspace').innerHTML(),/Fictional drop-off/);
   clean(t);await t.context.close();ok('connection loss keeps the current stop but blocks changes; lost access clears everything');
  }
  { // The Android bridge is used only when the app provides it, and errors are explained.
   const t=await open({init:()=>{window.sent=[];window.HOCNativeLocation={postMessage:message=>window.sent.push(message)}}}),{page,button}=t;await t.start();await t.tab('Mileage');await button('Start tracking').click();
   assert.deepEqual(await page.evaluate(()=>window.sent),['start:1']);await page.locator('#gps-state',{hasText:'Looking for GPS'}).waitFor();
   await page.evaluate(()=>window.HOCNativeLocation.onmessage({data:JSON.stringify({id:1,type:'error',code:1,message:'Precise location is off.',terminal:true})}));
   await page.locator('#tracker[data-state=error]').waitFor();assert.equal(await page.locator('#gps-detail').innerText(),'Precise location is off.');assert.equal(await button('Start tracking').isVisible(),true);await t.shot('gps-denied');
   clean(t);await t.context.close();
   const w=await open({geo:false});await w.start();await w.tab('Mileage');await w.button('Start tracking').click();await w.page.getByText('Location is blocked.').waitFor();await w.context.close();ok('blocked location is explained on Android and on the web');
  }
  for(const background of [true,false]){ // Android behind another app: new versions keep measuring, 1.0.0 still pauses.
   const t=await open({userAgent:'Mozilla/5.0 HOCDriverAndroid/'+(background?'1.1.0 BackgroundGPS':'1.0.0'),init:()=>{window.sent=[];window.HOCNativeLocation={postMessage:message=>window.sent.push(message)};let hidden=false;Object.defineProperty(document,'hidden',{get:()=>hidden});window.setHidden=value=>{hidden=value;document.dispatchEvent(new Event('visibilitychange'))};window.base=Date.now();window.fix=i=>[39.2+i*.0018,-85.92,5,window.base+i*10000];window.live=i=>{const [latitude,longitude,accuracy,timestamp]=window.fix(i);window.HOCNativeLocation.onmessage({data:JSON.stringify({id:1,type:'position',coords:{latitude,longitude,accuracy},timestamp})})}}}),{page,button}=t;
   await t.start();await button('Settings and help').click();assert.equal(await page.locator('#bubble-row').isVisible(),background);
   if(background){await button('Set up').click();assert.deepEqual(await page.evaluate(()=>window.sent),['bubble']);await t.shot('settings-android')}
   await button('Close').click();await t.tab('Mileage');await button('Start tracking').click();
   await page.evaluate(()=>{window.live(0);window.live(1);window.setHidden(true);window.HOCNativeLocation.onmessage({data:JSON.stringify({id:1,type:'batch',fixes:[2,3,4,5,6,7,8,9,10].map(window.fix)})});window.setHidden(false)});
   assert.equal(await page.locator('#gps-miles').innerText(),background?'1.2':'0.1');await t.shot('gps-background-'+background);
   if(background){
    assert.match(await page.locator('#gps-help').innerText(),/keeps going while you use other apps/);
    // An expired sign-in keeps the miles; signing out discards them.
    t.state.deny=true;await t.poll();await page.getByText('Your GPS miles are safe.').waitFor();assert.equal(await page.locator('#workspace').isVisible(),false);
    t.state.deny=false;await t.signIn();await page.locator('#gps-shortcut').click();assert.equal(await page.locator('#gps-miles').innerText(),'1.2');
    await button('Settings and help').click();await button('Sign out').click();await t.sheet('Sign out');await page.locator('#login-view').waitFor();
    assert.equal(await page.evaluate(()=>window.sent.at(-1)),'stop:1');assert.equal(await page.locator('#gps-miles').textContent(),'0.0');
   }else assert.match(await page.locator('#gps-help').innerText(),/only while this screen is open/);
   clean(t);await t.context.close();
  }
  ok('background miles count on the new app, never on the old one, and survive an expired sign-in');
  { // Remember me on Android. The fake store lives outside the page, like the real one.
   const store={token:'',allow:true,log:[]},ua='Mozilla/5.0 HOCDriverAndroid/1.2.0 BackgroundGPS';
   const phone=()=>{const bridge={postMessage:async message=>{const answer=await window.phoneVault(message);if(answer)bridge.onmessage({data:JSON.stringify(answer)})}};window.HOCNativeVault=bridge;window.HOCNativeLocation={postMessage(){}}};
   const t=await open({userAgent:ua,init:phone,before:context=>context.exposeFunction('phoneVault',message=>{
    store.log.push(message.split(':')[0]);
    if(message==='status')return {type:'status',state:store.token?'saved':'empty'};
    if(message==='open')return {type:'open',token:store.allow?store.token:''};
    if(message==='clear')store.token='';else if(message.startsWith('save:'))store.token=message.slice(5);
   })}),{page,button}=t,reopen=async()=>{await page.reload()};
   assert.equal(await page.locator('#remember').isChecked(),true);assert.equal(await button('Unlock').isVisible(),false);await t.shot('login-remember');
   await t.start();await page.waitForTimeout(100);const first=store.token;assert.match(first,/^refresh/);assert.ok(!store.log.includes('open'));
   await reopen();await page.getByRole('heading',{name:'Ready to drive?'}).waitFor();
   const renewals=t.state.calls.filter(c=>c.path==='/auth/v1/token');assert.equal(JSON.parse(renewals.at(-1).body).refresh_token,first);assert.notEqual(store.token,first);
   assert.ok(t.rpcs('mt_is_driver').length>=2);
   // Cancelled: nothing opens, and the password still works.
   store.allow=false;const calls=t.state.calls.length;await reopen();await button('Unlock').waitFor();await page.waitForTimeout(150);
   assert.equal(t.state.calls.length,calls);assert.equal(await page.locator('#workspace').isVisible(),false);await t.shot('login-unlock');
   // No connection keeps the saved sign-in for another try.
   store.allow=true;t.state.down=true;await button('Unlock').click();await page.getByText('No connection. Check your internet').waitFor();assert.ok(store.token);
   t.state.down=false;await button('Unlock').click();await page.getByRole('heading',{name:'Ready to drive?'}).waitFor();
   // Off and on again from Settings.
   await button('Settings and help').click();await page.locator('#unlock-toggle',{hasText:'Turn off'}).click();await page.locator('#unlock-toggle',{hasText:'Turn on'}).waitFor();assert.equal(store.token,'');
   await page.locator('#unlock-toggle').click();await page.locator('#unlock-toggle',{hasText:'Turn off'}).waitFor();assert.ok(store.token);await t.shot('settings-unlock');
   // Signing out forgets it.
   await button('Sign out').click();await page.getByText('You will need your password next time.').waitFor();await t.sheet('Sign out');await page.locator('#login-view').waitFor();await page.waitForTimeout(100);assert.equal(store.token,'');
   // Unticked means nothing is kept.
   await page.locator('#remember').uncheck();await t.start();await page.waitForTimeout(100);assert.equal(store.token,'');
   // Removed access deletes a saved sign-in.
   store.token='refresh-old';t.access.driver=false;await reopen();await page.getByText('Your session ended.').waitFor();await page.waitForTimeout(100);assert.equal(store.token,'');assert.equal(await button('Unlock').isVisible(),false);
   clean(t);await t.context.close();ok('remember me: unlock, cancel, offline, off, sign out and removed access');
  }
  { // Entries saved before the app asked: totals that need them are unknown until the driver sorts them out.
   const t=await open(),{page,sim,button,sheet,tab}=t,day=new Date().toLocaleDateString('en-CA',{timeZone:'America/Indiana/Indianapolis'}),old=(name,args)=>sim.request('/rest/v1/rpc/'+name,{body:JSON.stringify(args)});
   await old('mt_driver_log_mileage',{p_id:'old-miles',p_day:day,p_start:1000,p_end:1100});await old('mt_driver_add_expense',{p_id:'old-spend',p_day:day,p_category:'fuel',p_cents:400});await old('mt_driver_set_minutes',{p_day:day,p_minutes:90});
   await t.start();await tab('Earnings');const box=page.locator('#unmarked'),csv=async name=>{const [file]=await Promise.all([page.waitForEvent('download'),button(name).click()]);return readFileSync(await file.path(),'utf8')};await box.waitFor();
   assert.match(await box.innerText(),/Not marked real or test[\s\S]*Miles[\s\S]*10\.0 mi/);for(const want of [/Fuel[\s\S]*\$4\.00/,/Hours[\s\S]*1\.5 h/])assert.match(await box.innerText(),want);
   assert.equal(await page.locator('#takehome').innerText(),'Unknown');assert.equal(await page.locator('#e-per-hour').innerText(),'N/A');await t.shot('unmarked');
   await page.getByText('Full profit and loss').click();const file=await csv('Period P&L CSV');for(const want of [/Normalized driver profit,Unknown/,/Profit per hour,Unknown/,/Not marked real or test: miles,10/,/Not marked real or test: hours,1\.5/,/Not marked real or test: expenses,4\.00/])assert.match(file,want);
   for(const label of ['Remove 10.0 mi not marked','Remove $4.00 not marked','Remove 1.5 h not marked']){await box.getByRole('button',{name:label}).click();await sheet('Remove');await box.getByRole('button',{name:label}).waitFor({state:'detached'})}
   await box.waitFor({state:'hidden'});await page.locator('#takehome',{hasText:'$0.00'}).waitFor();
   await button('Log hours').click();await page.locator('#sheet').getByLabel('Test deliveries').check();await page.fill('#hours-input','2');await sheet('Save hours');await page.locator('#test-lines',{hasText:'2'}).waitFor();await t.shot('test-work');
   clean(t);await t.context.close();ok('old entries stay unknown until the driver removes them, and test hours stay apart');
  }
  for(const width of [320,360,390,430,1280]){ // Layout.
   const t=await open({width,height:width>800?900:740}),{page,sim,button}=t;await t.start();await button('Go online').click();await page.getByRole('heading',{name:'Waiting for orders'}).waitFor();
   sim.addOffer('zwanzigz-pizza-and-brewing');await t.poll();await button('Accept order').click();await page.getByRole('heading',{name:'Pick up at ZwanzigZ'}).waitFor();sim.addOffer('cookie-paradise');await t.poll();await page.locator('.offer').waitFor();
   for(const name of ['Drive','Earnings','Mileage']){
    await t.tab(name);for(const fold of await page.locator('.view:not([hidden]) .fold').all())await fold.evaluate(node=>{node.open=true});
    const problems=await page.evaluate(()=>{const out=[];if(document.documentElement.scrollWidth>innerWidth)out.push('horizontal scroll '+document.documentElement.scrollWidth);
     for(const node of document.querySelectorAll('button,a,input,select,summary')){const box=(node.matches('label > input[type=radio]')?node.parentElement:node).getBoundingClientRect();if(!box.width||!box.height||!node.checkVisibility())continue;if(box.height<44||(node.tagName!=='A'&&box.width<44))out.push(`${node.id||node.textContent} ${Math.round(box.width)}x${Math.round(box.height)}`);if(box.right>innerWidth+1||box.left<-1)out.push((node.id||node.textContent)+' off screen')}return out});
    assert.deepEqual(problems,[],`${name} at ${width}px`);await t.shot(`w${width}-${name.toLowerCase()}`);
   }
   clean(t);await t.context.close();
  }
  ok('no sideways scroll and 44px targets at 320, 360, 390, 430 and 1280px');
  // The runner keeps this screenshot under its existing allowlisted name.
  const t=await open();await t.start();await t.page.screenshot({path:path.join(root,'training-mobile.png'),fullPage:true});await t.context.close();
  console.log(`PASS: ${passed} driver workflows`);
 }finally{await browser.close();server.close()}
})().catch(error=>{console.error(error);process.exit(1)});
