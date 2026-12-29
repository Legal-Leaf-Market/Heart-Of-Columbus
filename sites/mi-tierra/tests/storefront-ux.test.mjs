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
