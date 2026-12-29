import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const read = p => readFileSync(new URL('../'+p,import.meta.url),'utf8');
const source=read('public/js/attribution.js');
function setup(host,pathname='/',slug=null,protocol='https:'){
  const events={},sent=[],window={};
  const document={body:{getAttribute:()=>slug},readyState:'complete',querySelectorAll:()=>[],addEventListener:(type,fn)=>{events[type]=fn;}};
  const ctx={window,document,location:{hostname:host,pathname,protocol},URL,URLSearchParams,navigator:{sendBeacon:(url,body)=>{sent.push({url,body:JSON.parse(body)});return true;}}};
  runInNewContext(source,ctx);
  return {a:window.HoCAttribution,events,sent,ctx};
}
const merchants=[
 ['mi-tierra','mi-tierra','mitierra'],
 ['cookie-paradise','cookie-paradise-llc','cookieparadise'],
 ['apna-kitchen','apna-kitchen','apnakitchen'],
 ['winnie-mochi-donut','winnie-mochi-donut','winniemochi'],
 ['zwanzigz','zwanzigz-pizza-and-brewing','zwanzigz']
];
test('all five use canonical merchant identities and the same browser adapter',()=>{
 for(const [folder,slug] of merchants){
  const html=read('sites/'+folder+'/index.html');
  assert.ok(html.includes('data-hoc-storefront="'+slug+'"'));
  assert.ok(html.includes('/js/attribution.js?v=__HOC_ATTR_VERSION__'));
  if(folder!=='mi-tierra') assert.ok(html.includes('data-hoc="'+slug+'|'));
 }
 assert.match(read('sites/mi-tierra/app/pickup.mjs'),/window\.HoCAttribution\?\.beacon\('mi-tierra','order'\)/);
 assert.ok(read('public/js/cart.js').includes('window.HoCAttribution'));
 assert.ok(!read('public/js/site.js').includes("sendBeacon('/api/handoff'"));
});
test('custom host scoping, same existing endpoint, no preview or local traffic',()=>{
 for(const [,slug,host] of merchants){
  let x=setup(host+'.heartofcolumbus.shop','/',slug);
  assert.equal(x.a.enabled(slug),true);
  assert.equal(x.a.beacon(slug,'order',{email:'never'}),true);
  assert.equal(x.sent[0].url,'https://heartofcolumbus.shop/api/handoff');
  assert.deepEqual(x.sent[0].body,{slug,kind:'order'});
  assert.equal(x.a.beacon('unrelated-shop','order'),false);
  for(const [h,p,protocol] of [['heartofcolumbus.shop','/preview/'+slug+'/','https:'],['deploy-preview-262--heartofcolumbus.netlify.app','/','https:'],['localhost','/','http:']]){
   x=setup(h,p,slug,protocol);
   assert.equal(x.a.beacon(slug,'order'),false);
   assert.equal(x.a.storefrontUrl('https://example.com/',slug,'order'),'https://example.com/');
   assert.equal(x.sent.length,0);
  }
 }
 const root=setup('heartofcolumbus.shop');
 root.a.beacon('footworks','order');
 assert.equal(root.sent[0].url,'/api/handoff');
 assert.equal(root.a.beacon('footworks','product'),true);
});
test('merchant link tags preserve vendor query and hash; no duplicate source or map tag',()=>{
 const {a,events,sent,ctx}=setup('winniemochi.heartofcolumbus.shop','/','winnie-mochi-donut');
 const href='https://order.mealkeyway.com/customer/release/index?mid=abc#menu';
 const link={href,getAttribute:()=> 'winnie-mochi-donut|order'};
 const e={type:'click',target:{closest:()=>link}};
 assert.equal(sent.length,0);events.click(e);
 const u=new URL(link.href);
 assert.equal(u.searchParams.get('mid'),'abc'); assert.equal(u.hash,'#menu');
 assert.equal(u.searchParams.get('utm_source'),'heartofcolumbus');
 assert.equal(u.searchParams.get('utm_campaign'),'order');
 assert.equal(sent.length,1);
 assert.equal(a.tag(link.href,'order'),link.href);
 assert.equal(a.tag('https://www.google.com/maps','order'),'https://www.google.com/maps');
 // A second script load cannot install another listener.
 const listener=events.click; runInNewContext(source,ctx); assert.equal(events.click,listener);
 events.auxclick({...e,type:'auxclick',button:2}); assert.equal(sent.length,1);
});
test('Cookie cart uses exact visit ID in Shopify and existing handoff payload',()=>{
 const slug='cookie-paradise-llc';
 const {a,sent}=setup('cookieparadise.heartofcolumbus.shop','/',slug);
 const click=a.visitId();
 const url=new URL(a.shopifyUrl('https://cookieparadise.co',[{variantId:'123',qty:2},{variantId:'456',qty:1}],false,click));
 url.searchParams.set('storefront','true');
 assert.equal(url.pathname,'/cart/123:2,456:1');
 assert.equal(url.searchParams.get('attributes[hoc_click]'),click);
 assert.equal(url.searchParams.get('utm_content'),click);
 assert.equal(url.searchParams.get('ref'),'heartofcolumbus');
 assert.equal(sent.length,0);
 a.beacon(slug,'cart',{click,ids:['123','456'],items:3,total:18,email:'not sent'});
 assert.deepEqual(sent[0].body,{slug,kind:'cart',click,ids:['123','456'],items:3,total:18});
 const preview=new URL(a.shopifyUrl('https://cookieparadise.co',[{variantId:'123',qty:2}],false,null,true));
 assert.equal(preview.search,'');
});
test('draft sample orders and external order links cannot mark paid conversions',()=>{
 for(const [folder] of merchants){
  const html=read('sites/'+folder+'/index.html');
  assert.ok(!html.includes('/api/conversion'));
 }
 const html=read('sites/cookie-paradise/index.html');
 assert.match(html,/checkoutCounted = window\.HoCAttribution\.beacon/);
 assert.match(html,/trackCheckout\(e\)/);
 assert.match(html,/HOC delivery is not active/);
});

test('root existing cart and link scripts are built with the same adapter, no extra load needed', async ()=>{
 const {mkdtemp,mkdir,writeFile,readFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {pathToFileURL}=await import('node:url');
 const {join}=await import('node:path');
 const {bundleAttribution}=await import('../src/attribution-bundle.mjs');
 const dir=await mkdtemp(join(tmpdir(),'hoc-attribution-test-'));
 try{
  await mkdir(join(dir,'js'));
  await writeFile(join(dir,'js','attribution.js'),source);
  await writeFile(join(dir,'js','site.js'),'window.siteLoaded=true;');
  await writeFile(join(dir,'js','cart.js'),'window.cartLoaded=!!window.HoCAttribution;');
  await bundleAttribution(pathToFileURL(dir+'/'));
  const site=await readFile(join(dir,'js','site.js'),'utf8'),cart=await readFile(join(dir,'js','cart.js'),'utf8');
  assert.ok(site.startsWith(source+'\n')); assert.ok(cart.startsWith(source+'\n'));
  const {ctx,events,sent}=setup('heartofcolumbus.shop');
  const listener=events.click;runInNewContext(site,ctx);runInNewContext(cart,ctx);
  assert.equal(ctx.window.siteLoaded,true);assert.equal(ctx.window.cartLoaded,true);
  assert.equal(events.click,listener);assert.equal(sent.length,0);
  assert.ok(!read('src/layout.mjs').includes('/js/attribution.js?'));
  assert.ok(read('build.mjs').includes('await bundleAttribution(out)'));
  assert.ok(read('sites/mi-tierra/netlify.toml').includes('../../public/js/attribution.js'));
 }finally{await rm(dir,{recursive:true,force:true});}
});
