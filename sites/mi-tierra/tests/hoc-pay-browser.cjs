// HOC Pay page test. Simulated API and a stand-in for the provider script, with the real
// security headers from netlify.toml. It is not evidence that real card fields work.
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path');
const {readFileSync,existsSync}=require('node:fs'),{chromium}=require('playwright');
const root=path.join(__dirname,'..'),types={'.html':'text/html','.mjs':'text/javascript','.css':'text/css'};
const csp=readFileSync(path.join(root,'netlify.toml'),'utf8').split('for = "/hoc-pay.html"')[1].match(/Content-Security-Policy = "([^"]+)"/)[1];
const db='https://jpsxgpnpopuczwqqfwft.supabase.co',STUB=`window.Stripe=(key,o)=>{const log=(...a)=>window.stripeCalls.push(a);window.stripeCalls??=[];log('init',key,o?.stripeAccount||null);return {
 elements:o=>{log('elements',Object.keys(o).join());return {create:(t,o)=>log('create',t,JSON.stringify(o))&&({mount:s=>{document.querySelector(s).textContent='Simulated card fields'},destroy(){}})}},
 confirmSetup:async o=>{log('confirmSetup',o.redirect);return {}},confirmCardPayment:async s=>{log('confirmCardPayment',s);await window.bankStep?.();return {error:{message:'browser answer is ignored'}}}}}`;
module.exports=async function(){
 const server=http.createServer((req,res)=>{const f=path.join(root,'dist',new URL(req.url,'http://x').pathname);if(!f.startsWith(path.join(root,'dist')+path.sep)||!existsSync(f))return res.writeHead(404).end();res.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream','content-security-policy':csp}).end(readFileSync(f))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;let browser;
 try{browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:undefined);
 for(const width of [390,1280]){
  const context=await browser.newContext({viewport:{width,height:844}}),page=await context.newPage(),calls=[],errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(/Content Security Policy/i.test(m.text()))errors.push(m.text())});
  let enabled=false,cards=[],next='paid',addresses=[],person={name:null,phone:null},expired=false,payFails=null,placed=false,quoteFails=null,buyFails=null,lag=0;
  const o={order_id:'10000000-0000-4000-8000-000000000001',order_number:7,merchant:'Sample Shop',food_cents:3000,tax_cents:210,driver_fee_cents:750,hoc_fee_cents:100,tip_cents:0,total_cents:4060,delivery_status:'new',payment_status:'awaiting',attempt_id:null,attempt_state:null,hold:null,refunded_cents:0};
  await context.route('**/*',async route=>{const u=new URL(route.request().url()),b=route.request().postDataJSON?.()??{},json=(v,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},body:JSON.stringify(v)});
   if(u.href==='https://js.stripe.com/endive/stripe.js')return route.fulfill({contentType:'text/javascript',body:STUB});
   if(u.pathname==='/api/hoc-pay'){
    if(route.request().method()==='GET')return json(enabled?{enabled:true,sandbox:true,supabaseUrl:db,anonKey:'fake',publishableKey:'pk_test_fake'}:{enabled:false});
    assert.equal(route.request().headers().authorization,'Bearer test');calls.push(b);
    if(expired)return json({ok:false,kind:'signin',error:'Sign in first.'},401);
    if(b.action==='quote'){if(quoteFails){const f=quoteFails;quoteFails=null;return json({ok:false,...f},422)}return json({ok:true,quote:{quote_id:b.quoteId,merchant:'Sample Shop',food_cents:3000,tax_cents:210,driver_fee_cents:750,hoc_fee_cents:100,total_cents:4060,distance_meters:4694,price_version:'v2'}})}
    if(b.action==='checkout'){if(buyFails){const f=buyFails;buyFails=null;return json({ok:false,...f},409)}placed=true;o.tip_cents=b.tipCents;o.total_cents=b.totalCents;return json({ok:true,orderId:o.order_id,totalCents:b.totalCents})}
    if(b.action==='card_start')return json({ok:true,clientSecret:'seti_x_secret_y'});
    if(b.action==='card_finish'){cards=[{id:b.consentId,brand:'visa',last4:'4242',exp_month:12,exp_year:2099,usable:true}];return json({ok:true,saved:true})}
    if(b.action==='card_remove'){cards=[];return json({ok:true,removed:true,pending:0})}
    if(b.action==='pay'){if(payFails){const f=payFails;payFails=null;return json({ok:false,...f},409)}Object.assign(o,{attempt_id:'20000000-0000-4000-8000-000000000001',attempt_state:'intent_ready'});await new Promise(r=>setTimeout(r,150));return json({ok:true,status:'requires_confirmation',accountId:'acct_sample1',clientSecret:'pi_x_secret_y'})}
    if(b.action==='cancel')next='canceled';
    if(next==='paid'&&lag-->0)return json({ok:true,status:'processing'});
    if(next==='paid')Object.assign(o,{attempt_state:'succeeded',payment_status:'confirmed'});else if(next!=='unfinished')Object.assign(o,{attempt_id:null,attempt_state:null});
    return json({ok:true,status:next});
   }
   if(u.origin===origin)return route.continue();if(u.origin!==db)return route.abort();
   if(route.request().method()==='OPTIONS')return json({});
   if(u.pathname==='/auth/v1/token')return json({access_token:'test',refresh_token:'test',expires_in:3600});if(u.pathname==='/auth/v1/logout')return json({});
   const f=u.pathname.split('/').pop();
   if(f==='hoc_pay_is_customer')return json(true);if(f==='hoc_pay_my_orders')return json(placed?[o]:[]);if(f==='hoc_pay_shops')return json([{merchant:'sample-shop',name:'Sample Shop'}]);if(f==='hoc_pay_my_cards')return json(cards);
   if(f==='hoc_pay_my_profile')return json({...person,addresses,terms:{version:'sandbox-1',body:'Sample terms for saving a card.'}});
   if(f==='hoc_pay_save_profile'){person={name:b.p_name,phone:b.p_phone};return json(true)}
   if(f==='hoc_pay_save_address'){addresses.push({id:b.p_id,label:b.p_label,address:b.p_address,city:b.p_city,state:'IN',zip:b.p_zip,notes:b.p_notes});return json(true)}
   if(f==='hoc_pay_remove_address'){addresses=addresses.filter(a=>a.id!==b.p_id);return json(true)}
   throw Error(u.pathname)});
  const says=t=>page.locator('#notice').getByText(t,{exact:false}).waitFor(),click=n=>page.getByRole('button',{name:n,exact:true}).click(),shot=n=>process.env.HOC_PAY_SHOTS?page.screenshot({path:`${process.env.HOC_PAY_SHOTS}/${n}-${width}.png`,fullPage:true}):null;
  await page.goto(origin+'/hoc-pay.html');await says('HOC Pay is not open.');assert.equal(await page.locator('#login').isVisible(),false);
  enabled=true;await page.reload();await page.getByLabel('Email').fill('test@example.test');await page.getByLabel('Password').fill('test-password');await click('Sign in');
  // Without an address there is no price. With one, the total follows the tip exactly.
  await page.getByText('No orders yet.').waitFor();assert.ok(await page.getByRole('button',{name:'Get delivery price'}).isDisabled());
  await click('Profile');await page.getByLabel('Name for this address').fill('Work');await page.getByLabel('Street address').fill('34 Fictional Street');await page.getByLabel('ZIP').fill('47201');await click('Save address');await says('Address saved');await click('Orders');
  quoteFails={kind:'too_far',error:'This address is more than 10 driving miles from the merchant, so it is outside the delivery area. Private Line Courier may be able to help.'};await click('Get delivery price');await says('Private Line Courier');assert.equal(await page.locator('#review').isVisible(),false);
  await click('Get delivery price');await page.locator('#review').waitFor();const total=()=>page.locator('#review-total').textContent(),tip=page.getByLabel('Tip for your driver, optional');
  assert.equal(await tip.inputValue(),'','no tip is chosen for the customer');assert.equal(await total(),'$40.60');await tip.fill('abc');assert.equal(await total(),'Check the tip');await click('Place test order');await says('dollars and cents');assert.equal(calls.some(c=>c.action==='checkout'),false);
  await tip.fill('5');assert.equal(await total(),'$45.60');await shot('review');buyFails={kind:'expired',error:'This price expired. Get a new price.'};await click('Place test order');await says('expired');await click('Get delivery price');assert.equal(await tip.inputValue(),'');
  await tip.fill('5');await page.getByRole('button',{name:'Place test order'}).dblclick();await says('Test order placed');const bought=calls.filter(c=>c.action==='checkout');assert.equal(bought.length,2,'double tap places one order');assert.deepEqual([bought[1].tipCents,bought[1].totalCents],[500,4560]);
  assert.deepEqual(Object.keys(calls.find(c=>c.action==='quote')).sort(),['action','addressId','cart','merchant','quoteId'],'the page sends no price or distance');calls.length=0;
  // Exact amounts, one named merchant, no pay button without a card.
  await page.getByRole('heading',{name:'Sample Shop · Order 7'}).waitFor();assert.deepEqual(await page.locator('#order-list dd').allTextContents(),['$30.00','$2.10','$7.50','$1.00','$5.00','$45.60']);assert.equal(await page.getByRole('button',{name:/^Pay /}).count(),0);
  assert.equal(await page.evaluate(()=>!!window.Stripe),false);
  // Consent is off until the customer turns it on, and nothing starts before that.
  await click('Add a card to pay');assert.equal(await page.locator('[name=agreed]').isChecked(),false);await click('Continue to card details');assert.equal(calls.length,0);
  await page.locator('[name=agreed]').check();await click('Continue to card details');await page.getByText('Simulated card fields').waitFor();await shot('card');
  assert.equal(await page.locator('input[autocomplete^="cc-"]').count(),0);assert.equal(calls[0].agreed,true);assert.equal(calls[0].termsVersion,'sandbox-1');
  await click('Save card');await says('Card saved');assert.equal(calls[1].consentId,calls[0].consentId);
  // Card saving runs on the HOC account; paying runs on the merchant account.
  await click('Orders');await shot('order');next='declined';const payButton='Pay $45.60 in test mode';
  await page.getByRole('button',{name:payButton}).dblclick();await says('declined');assert.equal(calls.filter(c=>c.action==='pay').length,1,'double tap starts one payment');
  assert.deepEqual(calls[2],{action:'pay',orderId:o.order_id,consentId:calls[0].consentId,totalCents:4560});
  assert.deepEqual((await page.evaluate(()=>window.stripeCalls)).filter(c=>c[0]==='init'),[['init','pk_test_fake',null],['init','pk_test_fake','acct_sample1']]);
  payFails={kind:'changed',error:'The total changed, so nothing was charged. Review the order again.'};await click(payButton);await says('total changed');
  // The bank step is left open: the same payment can be continued or canceled.
  next='unfinished';await click(payButton);await says('not finished');await shot('unfinished');assert.equal(await page.getByRole('button',{name:payButton}).count(),0);await page.getByRole('button',{name:'Continue with Visa ending in 4242'}).waitFor();
  await click('Cancel payment');await says('canceled');
  // The provider's fee record can lag the charge. The page looks again by itself.
  next='paid';lag=2;await click(payButton);await says('Test payment confirmed');assert.equal(lag,-1);assert.deepEqual((await page.evaluate(()=>window.stripeCalls)).filter(c=>c[0]==='create').map(c=>c[2]),[JSON.stringify({layout:{type:'accordion',defaultCollapsed:false},wallets:{link:'never'}})],'cards only');await page.getByText('Paid in test mode.').waitFor();assert.equal(await page.getByRole('button',{name:/^Pay /}).count(),0);await shot('paid');
  await click('Cards');await click('Remove Visa ending in 4242');await says('Card removed');
  await click('Profile');await page.getByLabel('Name',{exact:true}).fill('Sample Guest');await page.getByLabel('Mobile phone').fill('555');await click('Save profile');await says('10 digit');
  await page.getByLabel('Mobile phone').fill('(812) 555-0190');await click('Save profile');await says('Profile saved');assert.equal(person.phone,'+18125550190');
  await page.getByLabel('Name for this address').fill('Home');await page.getByLabel('Street address').fill('12 Fictional Street');await page.getByLabel('ZIP').fill('47201');await click('Save address');await says('Address saved');await shot('profile');await click('Remove Home');await says('Address removed');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no sideways scroll');
  assert.equal(await page.evaluate(()=>Object.keys(localStorage).length+Object.keys(sessionStorage).length),0,'nothing is kept in the browser');
  // Losing access clears the page.
  Object.assign(o,{attempt_state:'intent_ready',payment_status:'awaiting'});expired=true;await click('Sign out');await page.getByLabel('Email').fill('test@example.test');await page.getByLabel('Password').fill('test-password');await click('Sign in');await click('Check payment');await says('Please sign in again.');assert.equal(await page.locator('#account').isVisible(),false);assert.equal(await page.locator('#order-list').textContent(),'');
  assert.deepEqual(errors,[]);await context.close();console.log('PASS HOC Pay sandbox page '+width+'px');
 }}finally{await browser?.close();server.close()}
};
if(require.main===module)module.exports().catch(e=>{console.error(e);process.exit(1)});
