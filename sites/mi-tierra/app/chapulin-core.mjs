import {MENU} from './menu-data.mjs';
import {CULTURE} from './culture-data.mjs';

export const normalize = value => String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\.(?!\d)/g,' ').replace(/[^a-z0-9$ .]/g,' ').replace(/\s+/g,' ').trim();
const words = s => normalize(s).split(' ').filter(Boolean);
const own = (s,term) => (' '+s+' ').includes(' '+term+' ');
const any = (s,terms) => terms.some(t=>own(s,t));
const money = cents => '$'+(cents/100).toFixed(2);
const menuLink = {href:'index.html#tacos',label:'Explore the menu',es:'Explorar menú'};
const cultureLink = {href:'culture.html#explore',label:'Explore Mexico',es:'Explorar México'};
const visitLink = {href:'index.html#visit',label:'Hours & directions',es:'Horario y dirección'};
const practiceLink = {href:'index.html#practice',label:'Practice Spanish',es:'Practicar español'};
const callLink = {href:'tel:+18123760668',label:'Call Mi Tierra',es:'Llamar a Mi Tierra'};
const cartLink = {href:'index.html#order-ticket',label:'Review your order',es:'Ver tu pedido'};
const refNote = es => es?' Son precios de referencia del menú; confirma el precio y la disponibilidad con Mi Tierra.':' These are reference menu prices; confirm prices and availability with Mi Tierra.';
// Goes on every answer that names a dish. Matching allergy phrases will always miss some, so this does not depend on the question.
const safetyNote = es => es?' No puedo confirmar ingredientes ni alérgenos; pregunta al restaurante.':' I can’t confirm ingredients or allergens; ask the restaurant.';
const groups = [
 ['tacos',['taco','tacos']],['tortas',['torta','tortas','sandwich','sandwiches']],['burritos',['burrito','burritos','burro']],['antojitos',['antojito','antojitos','quesadilla','quesadillas','gordita','gorditas','sope','sopes','small plates']],['platillos',['plate','plates','platillo','platillos','entree','mains']],['mariscos',['seafood','mariscos']],['drinks',['drink','drinks','bebida','bebidas','horchata','agua']],['sides',['side','sides','acompanamientos']],['weekend',['weekend','fin de semana']]
];
const aliases = [['pastor',['al pastor','pastor']],['asada',['steak','asada','grilled steak']],['pollo',['chicken','pollo']],['pescado',['fish','pescado']],['camaron',['shrimp','camaron','camarones']],['vegetales',['vegetables','vegetales','veggie']],['chorizo',['chorizo']],['lengua',['tongue','lengua']],['barbacoa',['barbacoa']],['arrachera',['skirt steak','arrachera']]];
function groupFor(q){return groups.find(([,terms])=>any(q,terms))?.[0];}
function stateFor(q){if(any(q,['cdmx','mexico city','d f']))return CULTURE.find(x=>x.name==='Ciudad de México');return [...CULTURE].sort((a,b)=>b.name.length-a.name.length).find(x=>own(q,normalize(x.name)));}
function menuFor(q,context={}){
 const direct = MENU.map(item=>({item,terms:[item.name,item.one,item.many,item.e1,item.e2].map(normalize)}))
 .map(x=>({...x,score:Math.max(0,...x.terms.filter(t=>t.length>3&&own(q,t)).map(t=>t.length))}))
 .filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
 if(direct.length)return direct[0].item;
 const group=groupFor(q)||context.group;
 const filling=aliases.find(([,terms])=>any(q,terms))?.[0];
 if(filling){return MENU.find(m=>m.group===(group||'tacos')&&(m.id===filling||m.id.endsWith('-'+filling)))||MENU.find(m=>m.id===filling);}
 if(any(q,['horchata']))return MENU.find(m=>m.id==='horchata-'+(any(q,['large','grande'])?'lg':'med'));
 if(any(q,['jamaica']))return MENU.find(m=>m.id==='jamaica-'+(any(q,['large','grande'])?'lg':'med'));
 if(context.itemId&&any(q,['it','that','eso','ese','cuesta','price','precio','how much','cost']))return MENU.find(m=>m.id===context.itemId);
 return null;
}
// Any dietary question must reach the "cannot confirm" answer. Bare "soy" is Spanish for "I am", and seafood is also a menu category, so those need context.
const dietaryTerms=['allergy','allergies','allergic','allergen','allergens','alergia','alergias','alergico','alergica','alergicos','alergicas','alergeno','alergenos','intolerant','intolerance','intolerante','intolerantes','intolerancia','gluten','celiac','celiaco','celiaca','dairy','lactose','lactosa','lacteo','lacteos','nut','nuts','peanut','peanuts','almond','almonds','walnut','walnuts','pecan','pecans','cashew','cashews','nuez','nueces','cacahuate','cacahuates','cacahuete','cacahuetes','mani','almendra','almendras','shellfish','crustacean','crustaceans','crustaceo','crustaceos','sesame','sesamo','ajonjoli','soya','soja','soy free','soy sauce','egg free','milk free','wheat free','sin leche','sin huevo','sin trigo','vegan','vegano','vegana','vegetarian','vegetariano','vegetariana','halal','kosher','cross contamination','contaminacion cruzada','contain','contains','contiene','contienen','ingredient list','ingredient lists','lista de ingredientes'];
const foodInDish=['milk','leche','cheese','queso','egg','eggs','huevo','huevos','wheat','trigo','soy','lard','manteca','pork','cerdo','puerco','seafood','mariscos','fish','pescado','shrimp','camaron','camarones'];
// These are mostly asked about for allergies or diet. Pork, fish and seafood are also things to order, so they need a dish before the verb.
const sensitive=['milk','leche','cheese','queso','egg','eggs','huevo','huevos','wheat','trigo','soy','lard','manteca'];
// "Me trae" means "bring me", so it is an order, not a question about what a dish has.
const has=/\b(?:tienen?|usan?|llevan?|incluyen?|vienen? con|(?<!me )(?:trae|traen)|has|includes?|comes? with|any)\b|\b(?<!how much )(?:is|are|es|son)\b.*\b(?:with|con)\b/;
// Said by people who cannot or do not eat something: "can't have shrimp", "with no egg", "sin camarón", "no como puerco".
const avoids=/\b(?:can ?t|cannot|don ?t|do not|won ?t|avoid|avoiding|without|no|not|free of|sin|evito|evitar|libres? de)\b(.*)/;
const namesDish=q=>!!(groupFor(q)||menuFor(q)||any(q,['mole','moles','salsa','salsas','frijoles','beans','arroz','rice','tamal','tamales','pozole']));
function isDietary(q){
 if(any(q,dietaryTerms))return true;
 const plain=q.replace(/\bsoy\b(?! (?:sauce|free|in|en|milk))/g,' ');
 if(any(plain,sensitive)&&has.test(plain))return true;
 const avoided=plain.match(avoids)?.[1];
 if(avoided&&any(avoided,foodInDish))return true;
 const after=q.match(/\b(?:el|la|los|las|este|esta|estos|estas|y)\b.*?\b(?:tienen?|usan?|traen?|incluyen?|vienen? con)\b(.*)/)?.[1];
 if(after&&any(after,foodInDish))return true;
 if(namesDish(q)&&(any(q,['ingredient','ingredients','ingrediente','ingredientes'])||/\bwhat (?:does|do)\b.*\bhave in\b|\bwhat (?:comes|goes) (?:in|on)\b|\bcon que (?:esta|estan|se)\b/.test(q))&&!any(q,['market','grocery','groceries','mercado']))return true;
 // Ingredient questions take precedence even in a question that also asks for a price.
 if(/\b(?:does|do)\b(?! you\b).*\b(?:have|include|contain|use)\b|\b(?:is|are) there\b.*\bin\b|\b(?:made|prepared|cooked) (?:with|from|in)\b|\b(?:hech[oa]s?|preparad[oa]s?) (?:con|de|en)\b|\b(?:lleva|llevan)\b|\bhay\b.*\ben\b/.test(q)&&any(q,foodInDish))return true;
 // "Qué tienen?" and "Hay mariscos?" ask what is on offer, so "tiene" needs a named dish after it. A state alone is never a dish.
 if(/\b(?:what(?: s| is| are)? (?:in|inside)|what (?:is|are) .+ made (?:of|from|with)|que (?:lleva|llevan|contiene|contienen)|que (?:tiene|tienen) (?:el|la|los|las|un|una)|de que (?:esta|estan) hech[oa]s?)\b/.test(q)&&!any(q,['market','grocery','groceries','mercado'])&&(namesDish(q)||!any(q,['menu'])&&!stateFor(q)))return true;
 if(any(q,['ingredients in','ingredients of','ingredientes tiene','ingredientes tienen','ingredientes lleva','ingredientes llevan','ingredientes de']))return true;
 if(any(q,['market','grocery','groceries','mercado','how much','cost','price','cuanto','cuesta','precio']))return false;
 return /\b(?:does|lleva|llevan|tiene)\b|\b(?:is|are) there\b.* in\b|\bhay\b.* en\b/.test(q)&&any(q,foodInDish);
}
const phraseNum=['','un','dos','tres','cuatro','cinco','seis','siete','ocho','nueve','diez','once','doce'];
const numberWords={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,dozen:12,un:1,una:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10,once:11,doce:12,docena:12};
function quantity(q,fallback=1){const n=q.match(/(?<![$\d.])\b(\d+)\b(?!\.\d)(?! (?:dollars?|bucks|dolares))/)?.[1];if(n!==undefined)return Number(n);return words(q).map(x=>numberWords[x]).find(Boolean)||fallback;}
function phrase(item,n,q){return 'Buenas. ¿Me da '+(n===1?(item.fem?'una ':'un ')+item.one:(phraseNum[n]||n)+' '+item.many)+(any(q,['no onion','without onion','sin cebolla'])?', sin cebolla':'')+(any(q,['to go','takeout','para llevar'])?', para llevar':'')+', por favor? Gracias.';}
function stateReply(state,q,es,context){// Bare "son" is not a music word: it is also Spanish for "are".
 const wantsMusic=any(q,['music','musica','genre','genres','genero','generos','sound','sounds','dance','dances','baile','bailes','sones','son jarocho','son huasteco','ritmo','ritmos']),wantsFood=any(q,['food','foods','comida','comidas','cuisine','cocina','dish','dishes','platillo','platillos','plato','platos','comer','eat','taste']);
 const focus=wantsMusic===wantsFood?null:wantsMusic?'music':'food';
 const food=es?'En la mesa: '+state.dish+'. '+state.foodEs: 'On the table: '+state.dish+'. '+state.food+'.';
 const music=es?'En la música: '+state.musicEs+'.':'In the music: '+state.music+'.';
 return {text:(es?state.name+' está en '+state.regionEs+'. ':state.name+' is in the '+state.region+' grouping. ')+(focus==='music'?music:focus==='food'?food:food+' '+music)+(es?' Son ejemplos representativos, no exclusivos ni necesariamente disponibles en Mi Tierra.':' These are representative examples, not exclusive traditions or promises of availability at Mi Tierra.')+(focus==='music'?'':(es?' Ejemplos culinarios en revisión de fuentes.':' Food examples are pending source verification.')+safetyNote(es)),mood:'delighted',context:{...context,state:state.name,topic:'culture'},links:[{href:'culture.html?state='+encodeURIComponent(state.name)+'#explore',label:'Explore '+state.name,es:'Explorar '+state.name},...(focus==='food'?[]:[{href:state.source,label:'Music source',es:'Fuente musical',external:true}])],chips:es?['¿Y la música?','¿Y la comida?']:['What about the music?','What about the food?']};
}
export function answerChapulin(question,{lang='en',context={},cart=null}={}) {
 const q=normalize(question),es=lang==='es';
 const reply=(en,spanish,mood='welcome',links=[],chips=[],next={})=>({text:(es?spanish:en)+(next.topic==='menu'?safetyNote(es):''),mood,links,chips,context:{...context,...next}});
 const state=stateFor(q)||((context.topic==='culture'&&words(q).length<=7&&!groupFor(q)&&any(q,['music','musica','food','foods','comida','comidas','cuisine','cocina','dish','dishes','platillo','genre','genres','dance','baile']))?CULTURE.find(s=>s.name===context.state):null);
 if(!q)return reply('Ask me about a dish, Spanish phrase, or a state in Mexico.','Pregúntame por un platillo, una frase o un estado de México.','curious',[menuLink,cultureLink]);
 if(isDietary(q))return reply('I cannot confirm ingredients, shared cooking surfaces or dietary safety from the reference menu. Ask the restaurant directly before ordering, especially for allergies.','No puedo confirmar ingredientes, superficies de cocina compartidas ni seguridad alimentaria con el menú de referencia. Consulta directamente al restaurante antes de pedir, especialmente si tienes alergias.','curious',[callLink,menuLink]);
 if(any(q,['my cart','my order','cart','basket','mi pedido','carrito','mi orden'])){const lines=Array.isArray(cart?.items)?cart.items:[];const valid=lines.map(x=>({item:MENU.find(m=>m.id===x.id),qty:Number(x.qty)})).filter(x=>x.item&&Number.isInteger(x.qty)&&x.qty>0&&x.qty<=12);if(!valid.length)return reply('Your draft order is empty. Choose items from the menu; I can help you pick.','Tu pedido de prueba está vacío. Elige platillos del menú; puedo ayudarte.','welcome',[menuLink]);const total=valid.reduce((n,x)=>n+x.item.priceCents*x.qty,0),list=valid.map(x=>x.qty+' × '+x.item.name).join(', ');return reply('Your draft order: '+list+'. Reference subtotal '+money(total)+'. No payment or order has been submitted.'+safetyNote(false),'Tu pedido de prueba: '+list+'. Subtotal de referencia '+money(total)+'. No se ha enviado ni cobrado ningún pedido.'+safetyNote(true),'delighted',[cartLink]);}
 if(any(q,['delivery','deliver','pickup','online','checkout','entrega','recoger','domicilio','pedir en linea','pago','payment','credit card','refund','reembolso']))return reply('The draft storefront lets you build a pickup or delivery demo. It does not send a real order or collect payment. For an actual order, call Mi Tierra to confirm availability and arrangements.','El borrador permite armar una prueba de pedido para recoger o entregar. No envía pedidos reales ni cobra. Para pedir de verdad, llama a Mi Tierra y confirma disponibilidad.','welcome',[menuLink,callLink]);
 if(any(q,['address','directions','location','where are you','where is mi tierra','where is the store','where is the restaurant','direccion','ubicacion','donde estan','donde esta mi tierra','como llego','hours','open','close','closing','horario','abierto','abren','cierran','phone','telefono','call','llamar']))return reply('Mi Tierra is at 1461 Central Ave, Columbus, IN 47201. The draft lists daily hours of 9 AM to 9 PM, but please confirm current hours with the store. Phone: (812) 376-0668.','Mi Tierra está en 1461 Central Ave, Columbus, IN 47201. El borrador indica un horario diario de 9 AM a 9 PM; confirma el horario actual con la tienda. Teléfono: (812) 376-0668.','welcome',[visitLink,callLink]);
 if(state)return stateReply(state,q,es,context);
 if(any(q,['culture','cultura','states','estados','region','regions','regiones','mexico','mexican music','musica mexicana','mariachi','norteno','banda','huapango','son jarocho','pirekua','jarana','marimba'])&&!groupFor(q)){
  const found=CULTURE.filter(s=>any(q,[normalize(s.music).split(',')[0],normalize(s.musicEs).split(',')[0]].filter(x=>x.length>3)));
  const topic=found.length?found.slice(0,3).map(s=>s.name).join(', '):'Jalisco, Oaxaca, Veracruz, Michoacán, Yucatán';
  return reply('Mexico has 31 states and Mexico City, with richly overlapping food and musical traditions. Ask about a place such as '+topic+', or open Culture to compare regions.','México tiene 31 estados y la Ciudad de México, con una gran diversidad de tradiciones culinarias y musicales. Pregunta por '+topic+' o explora Cultura para comparar regiones.','delighted',[cultureLink],es?['Cuéntame sobre Oaxaca','Música de Veracruz']:['Tell me about Oaxaca','Music of Veracruz'],{topic:'culture'});
 }
 const item=menuFor(q,context),specific=!!item,group=groupFor(q);
 const requested=specific?quantity(q,item.id===context.itemId?context.quantity||1:1):1;
 if(!Number.isSafeInteger(requested)||requested<1||requested>999)return reply('Please use a whole quantity from 1 to 999 for a reference estimate. For large orders, call Mi Tierra directly.','Usa una cantidad entera de 1 a 999 para obtener un precio estimado. Para pedidos grandes, llama directamente a Mi Tierra.','curious',[callLink,menuLink]);
 const quantityNote=(n,es)=>n>12?(es?' El carrito de prueba admite hasta 12 por platillo. Para más, llama a Mi Tierra.':' The demo cart supports up to 12 per item. For more, call Mi Tierra.'):'';

 const spanish=any(q,['how do i say','how to say','in spanish','order in spanish','translate','practice','como se dice','como pido','practicar','en espanol','traduce']);
 if(spanish&&specific){let n=quantity(q,item.id===context.itemId?context.quantity||1:1),say=phrase(item,n,q);return reply('Try saying: '+say+' It means you are politely asking for '+n+' '+(n===1?item.e1:item.e2)+'.'+quantityNote(n,false),'Puedes decir: '+say+quantityNote(n,true),'delighted',[practiceLink,menuLink],es?['¿Cuánto cuesta?']:['How much is it?'],{itemId:item.id,quantity:n,group:item.group,topic:'menu'});}
 if(spanish)return reply('Start with “Buenas, ¿me da dos tacos de asada, por favor?” (Hello, may I have two steak tacos, please?). Ask for a specific dish and quantity and I can help you phrase it.','Empieza con “Buenas, ¿me da dos tacos de asada, por favor?”. Dime el platillo y la cantidad y te ayudo a formar la frase.','welcome',[practiceLink],es?['¿Cómo pido dos tacos al pastor?']:['How do I order two tacos al pastor in Spanish?'],{topic:'menu'});
 if(any(q,['recommend','suggest','try','hungry','first time','what should','what can i eat','recomienda','recomiendas','recomiendan','recomendacion','hambre','primera vez','que como','que pruebo','under','budget','less than','menos de','barato','cheap'])&&!specific){const match=q.match(/(?:under|less than|menos de|budget|hasta|\$)\s*\$?\s*(\d+(?:\.\d{1,2})?)/),cap=match?Math.round(Number(match[1])*100):Infinity;let items=(group?MENU.filter(m=>m.group===group):['pastor','asada','pollo','torta-asada','horchata-med'].map(id=>MENU.find(m=>m.id===id)).filter(Boolean)).filter(m=>m.priceCents<=cap).slice(0,4);if(!items.length)return reply('I could not find a listed option for that budget or preference. Try a different amount or browse the menu.','No encontré una opción en el menú de referencia con ese presupuesto. Prueba otro monto o explora el menú.','curious',[menuLink]);let picks=items.map(m=>m.name+' ('+money(m.priceCents)+')').join(', ');return reply('A few menu ideas: '+picks+'.'+refNote(false),'Algunas ideas del menú: '+picks+'.'+refNote(true),'delighted',[menuLink],es?['¿Cómo pido tacos al pastor?']:['How do I order tacos al pastor in Spanish?'],{group:group||'tacos',topic:'menu'});}
 if(specific){let n=quantity(q,item.id===context.itemId?context.quantity||1:1);const pricing=money(item.priceCents)+(n>1?' × '+n+' = '+money(item.priceCents*n):'');let day=item.days?(es?' Atención: aparece como opción de días específicos.':' Note: listed for specific days only.'):'';return reply(item.name+': '+item.en+'. Reference price '+pricing+'.'+day+refNote(false)+quantityNote(n,false),item.name+': '+item.es+'. Precio de referencia '+pricing+'.'+day+refNote(true)+quantityNote(n,true),'welcome',[menuLink],es?['¿Cómo lo pido en español?','¿Qué más hay?']:['How do I order it in Spanish?','What else do you recommend?'],{itemId:item.id,quantity:n,group:item.group,topic:'menu'});}
 if(group){let list=MENU.filter(m=>m.group===group).slice(0,5).map(m=>m.name+' ('+money(m.priceCents)+')').join(', ');return reply('Here are some options: '+list+'.'+refNote(false),'Aquí tienes algunas opciones: '+list+'.'+refNote(true),'welcome',[menuLink],[],{group,topic:'menu'});}
 if(any(q,['market','grocery','groceries','mercado','ingredients','ingredientes','meat counter','carniceria','butcher','cuts','cortes']))return reply('Mi Tierra includes a Mexican market and meat counter as well as the taquería. The draft does not have a verified inventory or meat-counter price list. Call the store for a specific cut or ingredient.','Mi Tierra cuenta con un mercado mexicano y carnicería, además de la taquería. El borrador no tiene inventario ni precios verificados de la carnicería. Llama para preguntar por un corte o ingrediente.', 'welcome',[{href:'index.html#market',label:'Explore the market',es:'Explorar el mercado'},{href:'index.html#meat',label:'Meat counter',es:'Carnicería'},callLink]);
 if(any(q,['thanks','thank you','gracias','muchas gracias','hola','hello','hi','buenas']))return reply('¡Con gusto! Ask me about the menu, a Spanish phrase, or a Mexican state.','¡Con gusto! Pregúntame sobre el menú, una frase o un estado de México.','delighted',[menuLink,cultureLink]);
 return reply('I’m not sure about that yet. I know the reference menu, Spanish ordering phrases, the store details and selected food and music traditions for all 32 Mexican federal entities. Ask a specific question, and I’ll help with what I know.','Aún no tengo esa información. Conozco el menú de referencia, frases para pedir, datos de la tienda y ejemplos culturales de las 32 entidades de México. Pregúntame algo más específico.','curious',[menuLink,cultureLink,callLink],es?['¿Qué me recomiendas?','Música de Oaxaca']:['What should I try?','Music of Oaxaca']);
}

