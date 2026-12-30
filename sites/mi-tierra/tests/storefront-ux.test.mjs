import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const home=read('index.html'),culture=read('culture.html'),build=read('build.mjs');
test('culture guide is published and visible from the storefront header and guide',()=>{
 assert.match(build,/'culture\.html'/);
 assert.match(home,/<a class="culture-link" href="culture\.html"/);
 assert.match(home,/href="culture.html"/);
 assert.match(culture,/<meta name="robots" content="noindex, nofollow">/);
 assert.match(culture,/href="index\.html"/);
});
test('all 32 federal entities appear once and have cuisine and music examples',()=>{
 const expected=['Aguascalientes','Baja California','Baja California Sur','Campeche','Chiapas','Chihuahua','Ciudad de México','Coahuila','Colima','Durango','Estado de México','Guanajuato','Guerrero','Hidalgo','Jalisco','Michoacán','Morelos','Nayarit','Nuevo León','Oaxaca','Puebla','Querétaro','Quintana Roo','San Luis Potosí','Sinaloa','Sonora','Tabasco','Tamaulipas','Tlaxcala','Veracruz','Yucatán','Zacatecas'];
 const cards=[...culture.matchAll(/<article class="state"><h3>(.*?)<\/h3>(.*?)<\/article>/gs)];
 assert.deepEqual(cards.map(c=>c[1]).sort(),expected.sort());
 for(const [,name,content] of cards){assert.match(content,/On the table/,name);assert.match(content,/In the music/,name);assert.match(content,/href="https:\/\//,name);assert.doesNotMatch(content,/data-es="undefined"/,name);}
});
test('home keeps owner-review labels, demo checkout and the existing cart hooks',()=>{
 assert.match(home,/Draft website for the owners/);assert.match(home,/noindex, nofollow/);
 for(const id of ['board','menu-tabs','menu-search','order-ticket','pickup-dialog','pickup-open','cart-count','cart-total','chapulin-root','hero-guide','practice-body','mobile-order'])assert.match(home,new RegExp('id="'+id+'"'));
 assert.match(home,/mt-cart-v2/);assert.match(home,/mt:cart/);assert.match(home,/pickup\.mjs\?v=delivery1/);assert.match(home,/aria-expanded="false" aria-controls="chapulin-panel"/);
 assert.doesNotMatch(home,/id="brushup"/);
});

test('the four discovery tiles include culture and all use present assets',()=>{
 const quick=home.match(/<nav class="quick"[\s\S]*?<\/nav>/)[0];
 assert.equal([...quick.matchAll(/<a href=/g)].length,4);
 assert.match(quick,/href="culture\.html"/);
 assert.match(quick,/culture-heritage\.webp/);
 assert.match(culture,/culture-heritage\.webp/);
 assert.ok(readFileSync(new URL('../brand/culture-heritage.webp',import.meta.url)).length>1000);
 assert.ok(culture.indexOf('class="toolbox"')<culture.indexOf('class="culture-scope"'));
});

test('culture geography and source caveats match between the page and state data',()=>{
 const data=read('app/culture-data.mjs');
 assert.doesNotMatch(culture+' '+data,/Pacific Northwest/);
 assert.match(culture,/Northwest Mexico/);assert.match(data,/Northwest Mexico/);
 assert.match(culture,/Food examples are pending source verification/);
 assert.equal((culture.match(/>Music source</g)||[]).length,32);
});
test('caption and comparison colors meet WCAG AA normal-text contrast',()=>{
 const css=read('brand/chapulin.css');
 const lum=hex=>[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
 const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
 const caption=css.match(/\.culture-page \.hero-image\{background:#([0-9a-f]{6})/i)[1];
 const text=css.match(/\.culture-page \.hero-image figcaption\{color:#([0-9a-f]{6})/i)[1];
 const south=css.match(/\.culture-feature article:nth-child\(3\)\{background:#([0-9a-f]{6});color:#([0-9a-f]{6})/i);
 assert.ok(contrast(caption,text)>=4.5);assert.ok(contrast(south[1],south[2])>=4.5);
});
