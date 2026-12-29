// Runs the rehearsal in four real browser windows against a throwaway database.
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const pg=(await import('pg')).default,{LATER,laterSql,practiceSchema}=await import('../src/schema.mjs'),{hashPassword,makePractice}=await import('../src/server.mjs');
 const pool=new pg.Pool({connectionString:process.env.PRACTICE_TEST_DB,max:12});const c=await pool.connect();await c.query('begin');await c.query(await practiceSchema());for(const [,f] of LATER)await c.query(await laterSql(f));await c.query('commit');c.release();
 const PW='made up test password',handle=makePractice({pool,logins:Object.fromEntries(['driver01','driver02','driver03','host'].map(n=>[n+'@practice.test',hashPassword(PW)]))});
 const dist=path.join(__dirname,'../dist'),CSP=/Content-Security-Policy = "(.+)"/.exec(fs.readFileSync(path.join(__dirname,'../netlify.toml'),'utf8'))[1],TYPES={'.html':'text/html; charset=utf-8','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
 const server=http.createServer(async(q,s)=>{const u='http://localhost:'+server.address().port+q.url,p=new URL(u).pathname;
  if(/^\/(api|auth|rest)\//.test(p)){const b=[];for await(const x of q)b.push(x);const r=await handle(new Request(u,{method:q.method,headers:q.headers,...(q.method==='POST'?{body:Buffer.concat(b)}:{})}));s.writeHead(r.status,Object.fromEntries(r.headers));return s.end(Buffer.from(await r.arrayBuffer()))}
  const f=path.join(dist,p==='/'?'index.html':p);if(!f.startsWith(dist)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);return s.end()}s.writeHead(200,{'content-type':TYPES[path.extname(f)]||'application/octet-stream','content-security-policy':CSP});s.end(fs.readFileSync(f))});
 await new Promise(r=>server.listen(0,'localhost',r));const base='http://localhost:'+server.address().port,errors=[],outside=new Set(),shots=process.env.SHOTS;
 const browser=await chromium.launch(),open=async(name,url,size)=>{const x=await browser.newContext({viewport:size,serviceWorkers:'block'}),p=await x.newPage();p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(name+': '+e.message));p.on('console',m=>m.type()==='error'&&errors.push(name+': '+m.text()));p.on('request',r=>{if(!r.url().startsWith(base))outside.add(r.url())});p.on('dialog',d=>d.accept());await p.goto(base+url);return p};
 const shot=async(p,n)=>shots&&p.screenshot({path:path.join(shots,n+'.png'),fullPage:true}),step=n=>console.log('ok '+n);
 try{
  const host=await open('host','/host.html',{width:820,height:900}),D=[];for(const n of [1,2,3]){const p=await open('driver0'+n,'/driver.html',{width:390,height:844});assert.match(await p.locator('.practice-bar').innerText(),/PRACTICE ONLY/);await p.fill('#email','driver0'+n+'@practice.test');await p.fill('#password',PW);await p.click('#login-submit');await p.locator('#workspace').waitFor();D.push(p)}
  await host.fill('[name=password]',PW);await host.click('#login button');await host.locator('#work').waitFor();step('four separate sign ins, practice bar on every phone');
  for(const p of D)await p.click('#availability-toggle');await host.click('#new');await host.getByRole('button',{name:'Offer to all drivers'}).click();
  for(const p of D)await p.getByRole('button',{name:/^Accept/}).first().waitFor();await shot(D[0],'offer');step('all three apps show the offer');
  await Promise.all(D.map(p=>p.getByRole('button',{name:/^Accept/}).first().click()));await host.getByText(/Accepted by driver/).waitFor();
  const n=Number(/driver 0(\d)/.exec(await host.getByText(/Accepted by driver/).innerText())[1])-1,w=D[n];await new Promise(r=>setTimeout(r,5000));for(const [i,p] of D.entries())assert.equal((await p.locator('#jobs').innerText()).includes('Practice Lane'),i===n);await shot(w,'accepted');step('one winner, others see no address');
  const ask=p=>p.getByRole('button',{name:/^Yes, /}).click();
  await w.getByRole('button',{name:'I have the order'}).click();await ask(w);await w.getByRole('button',{name:'Could not deliver'}).waitFor();await w.getByRole('button',{name:'Could not deliver'}).click();await shot(w,'fail-dialog');
  await w.getByLabel('Recipient unavailable').check();await w.getByRole('button',{name:'Start the return'}).click();await host.getByRole('button',{name:'It is back at the counter'}).click();await host.getByRole('button',{name:'Offer again'}).click();
  const m=(n+1)%3,z=D[m];await z.getByRole('button',{name:/^Accept/}).first().click();await host.getByText('Accepted by driver 0'+(m+1)).waitFor();await z.getByRole('button',{name:'I have the order'}).click();await ask(z);await new Promise(r=>setTimeout(r,4500));assert.ok(!(await w.locator('#jobs').innerText()).includes('Practice Lane'));step('returned and given to another driver, first one is locked out');
  await z.getByRole('button',{name:'Delivered'}).click();await ask(z);await host.getByText('Finished by').waitFor();const card=await host.locator('#orders .card').first().innerText();for(const x of ['Driver 0'+(m+1),'$10.50 fee and $5.00 tip','$1.00'])assert.ok(card.includes(x),x);await shot(host,'host');
  for(const [i,p] of D.entries()){await p.click('[data-tab=earnings]');await p.locator('#sum').waitFor();await new Promise(r=>setTimeout(r,300));const t=await p.locator('#sum').innerText();assert.equal(t.includes('$15.50'),i===m,t)}await shot(z,'earnings');step('paid once, only the driver who finished, HOC fee $1.00');
  await host.locator('#drivers .card').nth(0).getByRole('button',{name:'Remove access'}).click();await D[0].locator('#login-view').waitFor();step('removed driver is signed out');
  // The removed phone gets one refused call, which browsers log.
  const real=errors.filter(e=>!/status of (400|403|409)/.test(e));assert.deepEqual(real,[]);assert.deepEqual([...outside],[]);step('no page errors, no request left the practice site');
 }catch(e){for(const [i,x] of browser.contexts().entries())await shot(x.pages()[0],'fail'+i);throw e}
 finally{console.log('errors',errors,'outside',[...outside]);await browser.close();server.close();await pool.end()}
})().catch(e=>{console.error(e);process.exit(1)});
