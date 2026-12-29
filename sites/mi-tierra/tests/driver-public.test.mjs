// What ships to production must contain no training mode, sample orders or test fixtures.
import test from 'node:test';import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';import {readdir,readFile} from 'node:fs/promises';import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
execFileSync(process.execPath,['build.mjs'],{cwd:root});
const files=(await readdir(root+'dist',{recursive:true})).map(name=>name.replaceAll('\\','/'));
const text=async name=>readFile(root+'dist/'+name,'utf8');
test('published files include no training page, fixture, Android project or tests',()=>{
 assert.ok(files.includes('driver.html')&&files.includes('app/driver.mjs')&&files.includes('app/driver-ui.mjs')&&files.includes('app/driver-gps-source.mjs'));
 for(const name of files)assert.doesNotMatch(name,/training|driver-sim|fixtures|android|\.test\./i);
});
test('the driver page and everything it loads have no training or sample-order code',async()=>{
 const seen=new Set(),queue=['app/driver.mjs'];
 while(queue.length){const name=queue.pop();if(seen.has(name))continue;seen.add(name);
  for(const [,path] of (await text(name)).matchAll(/from\s*['"]\.\/([\w-]+\.mjs)/g))queue.push('app/'+path)}
 for(const name of ['driver.html','brand/driver.css','driver-sw.js','driver.webmanifest','app/driver.mjs','app/driver-ui.mjs','app/driver-gps-source.mjs'])
  assert.doesNotMatch(await text(name),/training|simulat|fictional|SIM-|sample (?:order|offer|merchant)/i,name);
 assert.ok(![...seen].some(name=>/training|sim/.test(name)));
 const driver=await text('app/driver.mjs');
 assert.doesNotMatch(driver,/URLSearchParams|location\.search|localStorage|sessionStorage|indexedDB|innerHTML/);
});
test('the driver page allows only its own scripts and the delivery database',async()=>{
 const toml=await readFile(root+'netlify.toml','utf8'),csp=toml.match(/for = "\/driver\.html"[\s\S]*?Content-Security-Policy = "([^"]+)"/)[1],html=await text('driver.html');
 assert.match(csp,/default-src 'none'/);assert.match(csp,/frame-ancestors 'none'/);assert.doesNotMatch(csp,/unsafe|\*/);
 assert.doesNotMatch(html,/<script(?![^>]*\ssrc=)|\son\w+=|\sstyle=/);assert.match(html,/noindex, nofollow/);
});
test('no visible long dashes in driver copy',async()=>{for(const name of ['driver.html','app/driver.mjs','app/driver-ui.mjs','driver-sw.js'])assert.doesNotMatch(await text(name),/[\u2013\u2014]/,name)});
test('the Android update notice stays off until a signed release is proven',async()=>{assert.deepEqual(JSON.parse(await text('driver-app-release.json')),{schema:1,enabled:false})});
test('the Android app allows exactly the page and database the site allows',async()=>{
 const policy=await readFile(root+'android-live/app/src/main/java/shop/heartofcolumbus/driver/LivePolicy.java','utf8'),toml=await readFile(root+'netlify.toml','utf8');
 assert.ok(toml.includes(policy.match(/DATABASE = "([^"]+)"/)[1]));assert.match(policy,/ORIGIN = "https:\/\/mitierra\.heartofcolumbus\.shop"/);
});
