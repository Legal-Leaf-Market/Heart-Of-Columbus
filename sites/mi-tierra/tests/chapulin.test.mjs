import test from 'node:test';
import assert from 'node:assert/strict';
import {answerChapulin} from '../app/chapulin-core.mjs';
import {CULTURE} from '../app/culture-data.mjs';
import {MENU} from '../app/menu-data.mjs';
const ask=(q,ctx={})=>answerChapulin(q,ctx);
test('menu price and conversation context',()=>{
 let r=ask('How much is a taco al pastor?');
 assert.match(r.text,/\$2.69/);
 assert.equal(r.context.itemId,'pastor');
 r=ask('How do I order it in Spanish?',{context:r.context});
 assert.match(r.text,/un taco al pastor/);
 assert.match(ask('How do I order two steak tacos in Spanish?').text,/dos tacos de asada/);
 assert.match(ask('¿Cómo pido dos tacos de asada?',{lang:'es'}).text,/dos tacos de asada/);
});
test('budget, location, cart and ordering safeguards',()=>{
 assert.match(ask('What should I try under $5?').text,/\$2.69/);
 assert.match(ask('Where are you located?').text,/1461 Central/);
 assert.match(ask('Can you deliver?').text,/does not send a real order/);
 assert.match(ask('Is this gluten free?').text,/cannot confirm/);
 assert.match(ask('My cart',{cart:{items:[{id:'asada',qty:2},{id:'invalid',qty:20}]}}).text,/\$5.38/);
 assert.match(ask('My cart').text,/empty/);
});
test('all 32 places have an answer, links, and bilingual music and food',()=>{
 assert.equal(CULTURE.length,32);
 for(const state of CULTURE){
  let r=ask('Music of '+state.name);
  assert.equal(r.context.state,state.name);
  assert.match(r.text,/In the music/);
  assert.ok(r.links.some(l=>l.href===state.source));
  assert.match(ask('What about the food?',{context:r.context}).text,/On the table/);
  assert.match(ask('Música de '+state.name,{lang:'es'}).text,/En la música/);
 }
});
test('unknown requests explicitly admit limits',()=>assert.match(ask('what is the temperature on mars').text,/not sure/));
test('follows a requested quantity through a later price question',()=>{
 const r=ask('How do I order two steak tacos in Spanish?');
 assert.equal(r.context.quantity,2);
 const next=ask('How much is it?',{context:r.context});
 assert.match(next.text,/\$2.69 × 2 = \$5.38/);
 assert.match(ask('How much is one taco al pastor?',{context:r.context}).text,/\$2.69/);
});
