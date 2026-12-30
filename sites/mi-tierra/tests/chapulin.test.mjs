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
test('every dietary question gets the cannot confirm answer, in both languages',()=>{
 for(const q of ['Is there dairy in the horchata?','Do the steak tacos contain nuts?','Does the fish taco have shellfish?','Is the al pastor taco lactose free?','Does the torta have cheese?','What are the ingredients in the horchata?','I am intolerant to milk','Is there egg in the torta?','I have a peanut allergy'])
  assert.match(ask(q).text,/cannot confirm ingredients, shared/,q);
 for(const q of ['¿La horchata tiene leche?','¿Los tacos de asada contienen nueces?','¿Tiene lácteos la quesadilla?','¿El taco de pescado contiene mariscos?','Soy alérgico a los mariscos','Soy intolerante a la lactosa','¿La torta lleva huevo?'])
  assert.match(ask(q,{lang:'es'}).text,/No puedo confirmar ingredientes, superficies/,q);
});
test('ordinary menu and market questions are not mistaken for dietary ones',()=>{
 for(const [q,lang] of [['Do you have fish tacos?','en'],['¿Tienen mariscos?','es'],['Seafood','en'],['Mexican ingredients at the market','en'],['Soy nuevo, ¿qué me recomiendas?','es'],['How much is a taco al pastor?','en']])
  assert.doesNotMatch(ask(q,{lang}).text,/cannot confirm ingredients, shared|No puedo confirmar ingredientes, superficies/,q);
});
test('price questions about fish or cheese dishes still get a price',()=>{
 assert.match(ask('How much does a fish taco cost?').text,/\$2\.69/);
 assert.match(ask('How much does the burro queso fundido cost?').text,/\$8\.99/);
 assert.match(ask('How much is the fish taco, and does it contain nuts?').text,/cannot confirm ingredients, shared/);
});
test('Spanish "son" (are) does not turn a food question into a music answer',()=>{
 for(const q of ['¿Cuáles son los platillos de Oaxaca?','¿Qué comidas son típicas de Jalisco?','¿Cuáles son las comidas de Veracruz?']){
  const t=ask(q,{lang:'es'}).text;assert.match(t,/En la mesa/,q);assert.doesNotMatch(t,/En la música/,q);
 }
 const music=ask('Háblame del son jarocho de Veracruz',{lang:'es'}).text;assert.match(music,/En la música/);assert.doesNotMatch(music,/En la mesa/);
 const both=ask('Comida y música de Oaxaca',{lang:'es'}).text;assert.match(both,/En la mesa/);assert.match(both,/En la música/);
});
test('quantities above twelve are priced as asked, never silently capped',()=>{
 assert.match(ask('How much are 15 steak tacos?').text,/× 15 = \$40\.35/);
 assert.match(ask('How much are ten steak tacos?').text,/× 10 = \$26\.90/);
 assert.match(ask('How do I order 15 steak tacos in Spanish?').text,/15 tacos de asada/);
 assert.doesNotMatch(ask('Is the steak taco 2.69?').text,/×/);
});

test('mixed price and ingredient questions prioritize unverified safety',()=>{
 for(const q of ['How much is a fish taco and does it have cheese?','What is in the horchata?','Is the tortilla made from wheat?'])assert.match(ask(q).text,/cannot confirm ingredients, shared/,q);
 for(const q of ['¿Cuánto cuesta la torta y lleva huevo?','¿Tiene cacahuetes la torta?','¿Qué lleva la horchata?'])assert.match(ask(q,{lang:'es'}).text,/No puedo confirmar ingredientes, superficies/,q);
 assert.match(ask('How much does a fish taco cost?').text,/\$2.69/);
});
test('reference estimates respect the demo cart limit and reject impossible quantities',()=>{
 const answer=ask('How much are 15 steak tacos?').text;
 assert.match(answer,/\$40.35/);assert.match(answer,/up to 12 per item/);
 for(const q of ['How much are 0 steak tacos?','How much are 999999999999999999999999999 steak tacos?'])assert.match(ask(q).text,/1 to 999/,q);
 assert.match(ask('¿Cuánto cuestan 15 tacos de asada?',{lang:'es'}).text,/hasta 12 por platillo/);
});
test('music links are not misrepresented as food citations',()=>{
 const food=ask('What food is typical in Oaxaca?');
 assert.match(food.text,/pending source verification/);
 assert.equal(food.links.filter(l=>l.external).length,0);
 assert.match(ask('Music of Oaxaca').links.find(l=>l.external).label,/Music source/);
});
test('asking what is on offer is a menu or culture question, not a dietary one',()=>{
 for(const [q,lang,expected] of [['¿Qué tienen de tacos?','es',/Tacos de asada/],['¿Qué tienen de bebidas?','es',/Horchata/],['¿Hay mariscos?','es',/Caldo de mariscos/],['¿Hay tacos de pescado?','es',/\$2\.69/],['¿Qué tiene Oaxaca de especial?','es',/Tlayudas/],['What is in Oaxaca?','en',/Tlayudas/]])
  assert.match(ask(q,{lang}).text,expected,q);
 for(const [q,lang] of [['¿Qué tiene la torta cubana?','es'],['¿Hay leche en la horchata?','es'],['¿Qué lleva la torta?','es'],["What's in the horchata?",'en'],['How much is a fish taco and does it have cheese?','en'],['¿Cuánto cuesta la torta y lleva huevo?','es']])
  assert.match(ask(q,{lang}).text,/cannot confirm ingredients, shared|No puedo confirmar ingredientes, superficies/,q);
});
test('ingredient questions get the safety answer in ordinary Spanish and English, with or without a state',()=>{
 for(const q of ['¿Los tacos tienen queso?','¿Tienen queso los tacos?','¿Las tortas tienen huevo?','¿Los frijoles tienen manteca?','¿Los tamales tienen puerco?','¿Tienen tacos sin queso?','¿La horchata es con leche?','¿Cuánto cuestan los tacos y tienen queso?','¿Usan manteca?','¿Qué tiene de ingredientes la torta?','¿Con qué está hecha la torta?','¿Qué tiene el mole de Oaxaca?','¿Qué lleva el mole de Puebla?'])
  assert.match(ask(q,{lang:'es'}).text,/No puedo confirmar ingredientes, superficies/,q);
 for(const q of ['Any milk in the horchata?','Can I get tacos without cheese?','What ingredients are in the torta?','What does the torta have in it?','What comes in the torta?','What is in the Oaxaca torta?'])
  assert.match(ask(q).text,/cannot confirm ingredients, shared/,q);
});
test('ordinary menu, market and culture questions are not turned into dietary ones',()=>{
 for(const q of ['¿Tienen tacos de pescado?','¿Tienen mariscos?','¿Qué mariscos tienen?','¿Cuánto cuesta un taco de pescado?','Soy nuevo, ¿qué me recomiendas?','¿Qué tiene Oaxaca de especial?','¿Tienen horchata?','¿Venden ingredientes en el mercado?'])
  assert.doesNotMatch(ask(q,{lang:'es'}).text,/No puedo confirmar ingredientes, superficies/,q);
 for(const q of ['Do you have fish tacos?','How much is a shrimp taco?','How much is a quesadilla with cheese?','What is in Oaxaca?','What comes from Jalisco?','Do you sell ingredients at the market?','Is there seafood?'])
  assert.doesNotMatch(ask(q).text,/cannot confirm ingredients, shared/,q);
});
const NOTE={en:'I can’t confirm ingredients or allergens; ask the restaurant.',es:'No puedo confirmar ingredientes ni alérgenos; pregunta al restaurante.'},FULL={en:/cannot confirm ingredients, shared cooking surfaces/,es:/No puedo confirmar ingredientes, superficies de cocina/};
test('every answer that names a dish carries the safety sentence, in both languages',()=>{
 const forms={en:['X','How much is X?','I want two X','How do I order X in Spanish?','I love X'],es:['X','¿Cuánto cuesta X?','Quiero dos X','¿Cómo pido X?','Me gusta X']};let seen=0;
 for(const lang of ['en','es']){
  for(const m of MENU)for(const f of forms[lang]){const q=f.replace('X',m.name),t=ask(q,{lang}).text;assert.ok(t.endsWith(NOTE[lang])||FULL[lang].test(t),lang+' '+q+' -> '+t);seen++}
  for(const q of ['tacos','tortas','burritos','drinks','bebidas','platillos','mariscos','sides','weekend','What do you recommend?','What should I try?','¿Qué me recomiendas?','tacos under $5','I am hungry','¿Cómo pido en español?'])assert.ok(ask(q,{lang}).text.endsWith(NOTE[lang]),lang+' '+q);
  for(const s of CULTURE)assert.ok(ask((lang==='es'?'Comida de ':'Food of ')+s.name,{lang}).text.endsWith(NOTE[lang]),s.name);
  assert.ok(ask('my cart',{lang,cart:{items:[{id:MENU[0].id,qty:2}]}}).text.endsWith(NOTE[lang]));
 }
 assert.ok(seen>300);
 for(const q of ['Where are you located?','Music of Oaxaca','hello'])assert.ok(!ask(q).text.includes('allergens'),q);
});
test('a dish menu follow-up and a budget follow-up keep the safety sentence',()=>{
 const first=ask('How much is a fish taco?');assert.ok(ask('how much is it',{context:first.context}).text.endsWith(NOTE.en));assert.ok(ask('How do I order that in Spanish?',{context:first.context}).text.endsWith(NOTE.en));
});
test('the five allergy phrases from the audit, and ones like them, get the full safety answer',()=>{
 for(const q of ['I can\'t have shrimp','I can’t have shrimp','I cannot have shrimp','I don\'t eat pork','Can I get the torta with no egg?','No cheese please','A torta without pork','Does the torta come with egg?','The taco has cheese?'])assert.match(ask(q).text,FULL.en,q);
 for(const q of ['¿La torta trae huevo?','¿Los tacos vienen con queso?','¿La horchata trae leche?','No puedo comer camarón','No como puerco','Tacos sin puerco','¿La torta incluye huevo?','¿La sopa trae camarón?'])assert.match(ask(q,{lang:'es'}).text,FULL.es,q);
 for(const [q,lang] of [['¿Me trae dos tacos de pescado?','es'],['Do you have shrimp tacos?','en'],['¿Tienen tacos de pescado?','es'],['Two tacos al pastor, no onion, in Spanish','en']])assert.doesNotMatch(ask(q,{lang}).text,FULL[lang],q);
});
