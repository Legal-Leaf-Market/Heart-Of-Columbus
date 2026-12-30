import test from 'node:test';
import assert from 'node:assert/strict';
import {chapterStats} from '../app/regional-discovery.mjs';
import {CULTURE} from '../app/culture-data.mjs';
import {readFileSync} from 'node:fs';
const page=readFileSync(new URL('../culture.html',import.meta.url),'utf8');
test('eight regions cover all 32 existing cultural records',()=>{
  const groups=new Map();
  for(const r of CULTURE){if(!groups.has(r.region))groups.set(r.region,[]);groups.get(r.region).push(r.name)}
  assert.equal(groups.size,8);
  assert.equal(new Set([...groups.values()].flat()).size,32);
  assert.equal([...groups.values()].reduce((n,names)=>n+chapterStats({names},new Set(names)).total,0),32);
});
test('chapter stats preserve original state order and show only search matches',()=>{
  const chapter={names:['Guerrero','Oaxaca','Chiapas']};
  assert.deepEqual(chapterStats(chapter,new Set(['Oaxaca','Chiapas','Jalisco'])),{total:3,matches:['Oaxaca','Chiapas']});
  assert.deepEqual(chapterStats(chapter,new Set()),{total:3,matches:[]});
});
test('regional discovery is progressive, bilingual and does not remove existing filter',()=>{
  assert.match(page,/id="regional-discovery"[^>]*hidden/);
  assert.match(page,/id="region"/);
  assert.match(page,/id="map-state"/);
  assert.match(page,/id="regional-title" data-es=/);
  assert.match(page,/id="regional-map-link" data-es=/);
  assert.match(page,/Food examples are pending source verification/);
});
