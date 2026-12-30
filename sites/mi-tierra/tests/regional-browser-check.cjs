// Same local server and Playwright setup as map-browser-check.cjs.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{}),headless:true,args:['--no-sandbox']});
 const base=new URL(process.env.MT_MAP_TEST_URL||'http://127.0.0.1:8179/culture.html');
 try {
 for(const width of [320,390,768,1024,1440]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[],outside=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(new URL(r.url()).origin!==base.origin)outside.push(r.url())});
  await page.goto(base.href);await page.locator('#regional-discovery').waitFor({state:'visible'});
  for(const lang of ['en','es']){
   await page.locator('[data-lang='+lang+']').click();
   assert.equal(await page.locator('.regional-chapter').count(),8);
   assert.equal(await page.locator('.regional-chapter[aria-pressed=true]').count(),0);
   for(const id of ['0','1','2','3','4','5','6','7']){
    const button=page.locator('.regional-chapter[data-region="'+id+'"]');
    await button.focus();await page.keyboard.press('Enter');
    assert.equal(await page.locator('#region').inputValue(),id);
    assert.equal(await button.getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('.regional-chapter[aria-pressed=true]').count(),1);
    assert.equal(await page.locator('#regional-all').getAttribute('aria-pressed'),'false');
    const n=await page.locator('.region[data-region="'+id+'"] .state').count();
    assert.equal(await page.locator('.state:not([hidden])').count(),n);
    assert.equal(await page.locator('.map-shape:not(.map-muted)').count(),n);
    assert.equal(await page.locator('#map-state option:enabled').count(),n+1);
    assert.equal(await page.locator('#regional-preview-title').textContent(),await page.locator('.region[data-region="'+id+'"] h2').textContent());
    assert.ok((await button.boundingBox()).height>=44);
   }
   await page.locator('#region').selectOption('5');
   assert.equal(await page.locator('.regional-chapter[data-region="5"]').getAttribute('aria-pressed'),'true');
   await page.locator('#search').fill('Oaxaca');
   assert.equal(await page.locator('#regional-preview-places').textContent(),'Oaxaca');
   assert.equal(await page.locator('.map-shape:not(.map-muted)').count(),1);
   await page.locator('#regional-map-link').click();
   assert.equal(await page.evaluate(()=>document.activeElement.id),'map-state');
   await page.locator('#search').fill('no-match-123');
   assert.equal(await page.locator('#regional-map-link').isEnabled(),false);
   assert.equal(await page.locator('.map-shape:not(.map-muted)').count(),0);
   await page.locator('#regional-all').click();
   assert.equal(await page.locator('#region').inputValue(),'all');
   assert.equal(await page.locator('#search').inputValue(),'no-match-123');
   assert.equal(await page.locator('#regional-preview').isVisible(),false);
   await page.locator('#search').fill('');
   assert.equal(await page.locator('.map-shape:not(.map-muted)').count(),32);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
  console.log(width,'regional parity PASS');await page.close();
 }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exit(1)});
