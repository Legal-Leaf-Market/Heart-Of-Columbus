// Run against the local static application with Playwright installed in NODE_PATH.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const errors=[],apiCalls=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().includes('/api/')||r.url().includes('/rest/v1/'))apiCalls.push(r.url())});page.on('dialog',d=>d.accept());
  await page.goto('http://127.0.0.1:8765/driver.html?mode=training');
  await page.getByRole('button',{name:'Go online',exact:true}).click();
  for(const [index,slug] of ['cookie-paradise','zwanzigz-pizza-and-brewing'].entries()){
   await page.locator('#training-merchant').selectOption(slug);await page.locator('#training-add').click();
   await page.getByRole('button',{name:'Accept delivery',exact:true}).click();
   await page.getByRole('button',{name:'Confirm collected',exact:true}).click();
   await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();
   await page.waitForFunction(count=>document.querySelector('#today-orders').textContent===String(count),index+1);
  }
  assert.equal(await page.locator('#today-pay').innerText(),'$16.50');
  await page.getByRole('button',{name:'Earnings',exact:true}).click();
  const report=await page.locator('#pnl-table').innerText();
  assert.match(report,/Cookie Paradise/);assert.match(report,/ZwanzigZ/);assert.match(report,/\$2\.00/);
  assert.deepEqual(errors,[]);assert.deepEqual(apiCalls,[]);
  console.log('PASS: phone viewport two merchant deliveries, consolidated earnings, no live calls');
  await page.screenshot({path:'training-mobile.png',fullPage:true});
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
