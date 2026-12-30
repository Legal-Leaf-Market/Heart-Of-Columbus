import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MEXICO_MAP,MAP_VIEWBOX,CENTRAL_VIEWBOX} from '../app/mexico-map-data.mjs';
import {CULTURE} from '../app/culture-data.mjs';
import {mapEntries,mapStateMatch} from '../app/mexico-map.mjs';
const html=readFileSync(new URL('../culture.html',import.meta.url),'utf8');
test('real map has 32 unique named entities, exactly one noninteractive island',()=>{
  assert.equal(MEXICO_MAP.length,33);
  assert.equal(MEXICO_MAP.filter(g=>!g.name).length,1);
  const entries=mapEntries();
  assert.equal(entries.length,32);
  assert.deepEqual(entries.map(e=>e.record.name).sort(),CULTURE.map(r=>r.name).sort());
  assert.deepEqual(mapStateMatch('CIUDAD DE MEXICO').name,'Ciudad de México');
  assert.equal(mapStateMatch('Estado de México').name,'Estado de México');
  assert.equal(new Set(MEXICO_MAP.map(g=>g.id)).size,33);
  for(const g of MEXICO_MAP){
    assert.match(g.path,/^M[-\d]+,[-\d]+L/);assert.ok(g.path.endsWith('Z'));
    for(const m of g.path.matchAll(/(-?\d+),(-?\d+)/g)){
      const x=+m[1], y=+m[2];assert.ok(x>=MAP_VIEWBOX[0]&&x<=MAP_VIEWBOX[0]+MAP_VIEWBOX[2]);assert.ok(y>=MAP_VIEWBOX[1]&&y<=MAP_VIEWBOX[1]+MAP_VIEWBOX[3]);
    }
  }
});
test('invalid or duplicate geography fails closed to the original cards',()=>{
  assert.deepEqual(mapEntries(MEXICO_MAP.slice(1,-1)),[]);
  const named=MEXICO_MAP.find(g=>g.name);
  assert.deepEqual(mapEntries(MEXICO_MAP.map(g=>g.name==='Oaxaca'?{...g,name:named.name}:g)),[]);
});
test('map preserves explicit draft notice, source caveat, list, and dialog semantics',()=>{
  assert.match(html,/noindex, nofollow/);assert.match(html,/Food examples pending source verification/);
  assert.match(html,/id="mexico-explorer"[^>]*hidden/);
  assert.match(html,/id="map-state"/);assert.match(html,/<dialog id="map-sheet" aria-labelledby="map-sheet-title"/);
  assert.match(html,/Natural Earth/);assert.match(html,/Admin 1 v5\.1\.1/);assert.doesNotMatch(html,/Highcharts/i);assert.match(html,/Approximate boundaries/);
  assert.equal((html.match(/<article class="state">/g)||[]).length,32);
  assert.match(html,/mt:culture-filter/);
});

test('direct Natural Earth data provenance and central zoom bounds',()=>{
 const data=readFileSync(new URL('../app/mexico-map-data.mjs',import.meta.url),'utf8');
 assert.match(data,/efc59726337323058f9446210adc96673179cd344e053666ee3d28cb58ba2b05/);
 assert.match(data,/naturalearth\.s3\.amazonaws\.com/);
 assert.doesNotMatch(data,/Highcharts/i);
 assert.ok(CENTRAL_VIEWBOX[2]<MAP_VIEWBOX[2]/2&&CENTRAL_VIEWBOX[3]<MAP_VIEWBOX[3]/2);
 for(const name of ['Ciudad de México','Morelos','Tlaxcala']){
   const feature=MEXICO_MAP.find(g=>g.name===name);
   assert.ok(feature);assert.ok(html.includes('data-map-quick="'+name+'"'));
   for(const m of feature.path.matchAll(/(-?\d+),(-?\d+)/g)){
     const x=+m[1],y=+m[2];assert.ok(x>=CENTRAL_VIEWBOX[0]&&x<=CENTRAL_VIEWBOX[0]+CENTRAL_VIEWBOX[2]);assert.ok(y>=CENTRAL_VIEWBOX[1]&&y<=CENTRAL_VIEWBOX[1]+CENTRAL_VIEWBOX[3]);
   }
 }
});
