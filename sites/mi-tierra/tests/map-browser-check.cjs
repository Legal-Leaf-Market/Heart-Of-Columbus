// Run against a local storefront server, with Playwright installed. Optional CHROMIUM_BIN, MT_MAP_TEST_URL, MT_MAP_SCREENSHOT_DIR.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{let browser=await chromium.launch({...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{}),headless:true,args:['--no-sandbox']});let count=0; const base=new URL(process.env.MT_MAP_TEST_URL||'http://127.0.0.1:8179/culture.html');
for(const width of [320,390,768,1024,1440]){
 const page=await browser.newPage({viewport:{width,height:900}});const errs=[],external=[];page.on('pageerror',e=>errs.push(e.message));page.on('request',r=>{if(new URL(r.url()).origin!==base.origin)external.push(r.url())});
 await page.goto(base.href);await page.locator('#mexico-explorer').waitFor({state:'visible'});assert.equal(await page.locator('#mexico-map path[role=button]').count(),32);
 assert.equal(await page.locator('#mexico-map .map-island').count(),1);
 assert.equal(await page.locator('#map-state option').count(),33);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'overflow '+width);
 for(const lang of ['en','es']){
  await page.locator('[data-lang='+lang+']').click();assert.equal(await page.evaluate(()=>document.documentElement.lang),lang);
  await page.locator('#search').fill('Oaxaca');assert.equal(await page.locator('.state:not([hidden])').count(),1);assert.equal(await page.locator('.map-shape:not(.map-muted)').count(),1);assert.equal(await page.locator('#map-state option:enabled').count(),2);
  await page.locator('#map-state').selectOption('Oaxaca');assert.equal(await page.locator('#map-detail-name').textContent(),'Oaxaca');assert.ok(page.url().includes('state=Oaxaca'));
  if(width<=760){await page.locator('#map-sheet').waitFor({state:'visible'});assert.equal(await page.locator('#map-sheet-title').textContent(),'Oaxaca');await page.keyboard.press('Escape');await page.locator('#map-sheet').waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement.id==='map-state');}
  if(width<=760){
   // Exercise the real Chapulín link twice: first changes the fragment, second
   // is the exact same URL. Both must reveal selected details without a reload.
   await page.evaluate(()=>{const u=new URL(location.href);u.hash='';history.replaceState(history.state,'',u);window.__mapNavigationMarker=true;});
   for(const repeat of [false,true]){
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.locator(repeat?'#chapulin-launch':'#map-ask').click();
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.locator('#chapulin-panel a[href*="state=Oaxaca"]').last().click();
    await page.waitForFunction(()=>{const rect=document.querySelector('#map-detail-name').getBoundingClientRect();return rect.top>=document.querySelector('.top').getBoundingClientRect().bottom&&rect.bottom<innerHeight});
    assert.equal(await page.evaluate(()=>window.__mapNavigationMarker),true);
    assert.equal(await page.locator('#chapulin-panel').isVisible(),false);assert.equal(new URL(page.url()).hash,'#explore');
   }
  }
  assert.equal(await page.locator('.map-selected').count(),1);await page.locator('#region').selectOption('0');assert.equal(await page.locator('.map-selected').count(),0);assert.equal(await page.locator('.map-shape:not(.map-muted)').count(),0);
  await page.locator('#region').selectOption('all');await page.locator('#search').fill('');assert.equal(await page.locator('.map-shape:not(.map-muted)').count(),32);
  const fullBox=await page.locator('#mexico-map').getAttribute('viewBox');await page.locator('#map-zoom').click();assert.notEqual(await page.locator('#mexico-map').getAttribute('viewBox'),fullBox);
  await page.locator('#mexico-map').scrollIntoViewIfNeeded();
  assert.equal(await page.evaluate(()=>{
   const svg=document.querySelector('#mexico-map'),r=svg.getBoundingClientRect();
   if(getComputedStyle(svg).overflow!=='hidden')return false;
   for(let x=4;x<innerWidth;x+=12)for(let y=4;y<innerHeight;y+=12){
    if(x>=r.left-1&&x<=r.right+1&&y>=r.top-1&&y<=r.bottom+1)continue;
    if(document.elementFromPoint(x,y)?.closest('.map-shape'))return false;
   }
   return true;
  }),true,'zoom must not cover adjacent controls');
  await page.locator('[data-map-quick="Morelos"]').click();assert.equal(await page.locator('#map-detail-name').textContent(),'Morelos');
  if(width<=760){await page.keyboard.press('Escape');await page.waitForFunction(()=>document.activeElement?.dataset?.mapQuick==='Morelos');}
  await page.locator('#map-zoom').click();assert.equal(await page.locator('#mexico-map').getAttribute('viewBox'),fullBox);
  await page.locator('.map-shape[tabindex="0"]').focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');assert.equal(await page.locator('.map-selected').count(),1);if(width<=760){assert.equal(await page.locator('#map-sheet').isVisible(),true);await page.keyboard.press('Escape');}
  await page.locator('#map-clear').click();assert.equal(await page.locator('.map-selected').count(),0);
  count+=13;
 }
 await page.locator('#map-state').selectOption('Ciudad de México');if(width<=760){await page.locator('#map-sheet-ask').click()}else await page.locator('#map-ask').click();
 assert.equal(await page.locator('#chapulin-panel').isVisible(),true);assert.match(await page.locator('.chap-transcript').innerText(),/Ciudad de México/i);
 await page.keyboard.press('Escape');assert.equal(await page.locator('#chapulin-panel').isVisible(),false);
 await page.goto(new URL('?state=Estado%20de%20M%C3%A9xico#explore',base).href);await page.locator('#mexico-explorer').waitFor({state:'visible'});assert.equal(await page.locator('#map-detail-name').textContent(),'Estado de México');assert.equal(await page.locator('.map-shape:not(.map-muted)').count(),32);assert.equal(await page.locator('#map-sheet').isVisible(),false);
 if(width<=760)await page.waitForFunction(()=>{const rect=document.querySelector('#map-detail-name').getBoundingClientRect();return rect.top>=document.querySelector('.top').getBoundingClientRect().bottom&&rect.bottom<innerHeight});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errs,[]);assert.deepEqual(external,[]);
 if(process.env.MT_MAP_SCREENSHOT_DIR&&[390,1440].includes(width)){await page.locator('#mexico-explorer').scrollIntoViewIfNeeded();await page.screenshot({path:process.env.MT_MAP_SCREENSHOT_DIR+'/map-'+width+'.png'});}
 console.log(width,'pass');count+=10;await page.close();
}
console.log('All five viewport checks passed');await browser.close()})().catch(e=>{console.error(e);process.exit(1)});
