// Transcribed from the colorful spiral-bound Yelp menu photos supplied by Jacob.
// Photo dates/current prices are not verified. Reference prices only.
// Other provided photos show a different price list; do not mix that list in.
export const GROUPS=[
 ['tacos','Tacos','Tacos'],['tortas','Tortas','Sandwiches'],['burritos','Burritos','Burritos'],
 ['antojitos','Antojitos','Small plates'],['platillos','Platillos','Main dishes'],['mariscos','Mariscos','Seafood'],
 ['weekend','Fines de semana','Weekend specials'],['sides','Acompañamientos','Sides'],['drinks','Bebidas','Drinks']
];
const rows=[];
function add(id,group,name,priceCents,en,es,one,many,e1,e2,opts={}){
 rows.push({id,group,name,priceCents,en,es,one,many,e1,e2,...opts});
}
const fillings={
 asada:['asada','grilled steak','carne de res asada'],pastor:['al pastor','seasoned pork','puerco adobado'],pollo:['de pollo','chicken','pollo'],
 arrachera:['de arrachera','skirt steak','arrachera de res'],chorizo:['de chorizo','Mexican sausage','chorizo'],
 carnitas:['de carnitas','braised pork','carnitas de puerco'],cabeza:['de cabeza','beef head','cabeza de res'],
 cecina:['de cecina','salted steak','cecina'],pescado:['de pescado','fish','pescado'],tripa:['de tripa','beef tripe','tripa de res'],
 lengua:['de lengua','beef tongue','lengua de res'],barbacoa:['de barbacoa','barbacoa','barbacoa'],
 camaron:['de camarón','shrimp','camarón'],campechano:['campechano','mixed meats','carnes mixtas'],
 vegetales:['de vegetales','vegetables','vegetales'],cueritos:['de cueritos','pork skin','cueritos'],
 tinga:['de tinga de pollo','seasoned shredded chicken','tinga de pollo'],chicharron:['de chicharrón','pork rind','chicharrón']
};
function taco(id,cents){const f=fillings[id],suffix=id==='asada'?'de asada':f[0];add(id,'tacos','Tacos '+(suffix==='campechano'?'campechanos':suffix),cents,f[1],f[2],'taco '+suffix,'tacos '+(suffix==='campechano'?'campechanos':suffix),f[1]+' taco',f[1]+' tacos',{taco:1})}
for(const [id,cents] of [['asada',269],['pastor',269],['pollo',249],['arrachera',299],['chorizo',269],['campechano',269],['cabeza',269],['cecina',269],['pescado',269],['tripa',269],['lengua',269],['barbacoa',269],['camaron',349],['vegetales',269],['cueritos',269]])taco(id,cents);
function variant(id,group,base,plural,f,cents,fem=false,extra=''){const [s,en,es]=fillings[f],suffix=f==='asada'?'de asada':s;add(id,group,base+' '+suffix,cents,en+(extra?' · '+extra:''),es,base.toLowerCase()+' '+suffix,plural+' '+suffix,en+' '+base.toLowerCase(),en+' '+plural,{fem:fem?1:0})}
for(const f of ['asada','pollo'])variant('torta-'+f,'tortas','Torta','tortas',f,699,true);
for(const [id,name,en,es,cents] of [
 ['milanesa-pollo','Torta milanesa de pollo','breaded chicken','milanesa de pollo',799],['milanesa-res','Torta milanesa de res','breaded beef','milanesa de res',799],
 ['lengua','Torta de lengua','beef tongue','lengua de res',799],['cubana','Torta cubana','steak, frank and egg','bistec, salchicha y huevo',899],
 ['coreana','Torta coreana','Mexican sausage and egg','chorizo y huevo',699],['hawaiana','Torta hawaiana','ham, frank and pineapple','jamón, salchicha y piña',799],
 ['poblana','Torta poblana','steak and poblano pepper','bistec y rajas de poblano',699]
])add('torta-'+id,'tortas',name,cents,en,es,name.toLowerCase(),name.toLowerCase().replace(/^torta /,'tortas '),'torta '+en,'tortas '+en,{fem:1});
add('burro-queso','burritos','Burro queso fundido',899,'melted cheese burrito','queso fundido','burro de queso fundido','burros de queso fundido','melted cheese burrito','melted cheese burritos');
for(const f of ['asada','pollo','chorizo']){variant('burrito-'+f,'burritos','Burrito','burritos',f,749);variant('burrito-salsa-'+f,'burritos','Burrito en salsa','burritos en salsa',f,899)}
for(const f of ['lengua','cabeza','barbacoa'])variant('burrito-'+f,'burritos','Burrito','burritos',f,799);
for(const f of ['asada','chorizo','pollo']){
 variant('gordita-'+f,'antojitos','Gordita','gorditas',f,349,true);
 variant('quesadilla-'+f,'antojitos','Quesadilla','quesadillas',f,699,true);
 variant('quesadilla-grande-'+f,'antojitos','Quesadilla grande','quesadillas grandes',f,799,true);
}
variant('tostada-tinga','antojitos','Tostada','tostadas','tinga',349,true);
add('chimichanga','antojitos','Chimichanga',699,'fried burrito; ask about filling','pregunte por el relleno','chimichanga','chimichangas','chimichanga','chimichangas',{fem:1});
variant('huarache-asada','antojitos','Huarache','huaraches','asada',749);variant('huarache-lengua','antojitos','Huarache','huaraches','lengua',849);
for(const f of ['tinga','chicharron'])variant('empanada-'+f,'antojitos','Empanada','empanadas',f,349,true);
add('sope','antojitos','Sope',499,'thick corn masa base; ask about filling','pregunte por el relleno','sope','sopes','sope','sopes');
for(const f of ['tripa','lengua','arrachera'])variant('sope-'+f,'antojitos','Sope','sopes',f,599);
function plate(id,group,name,cents,en,es='',extra={}){add(id,group,name,cents,en,es||name.toLowerCase(),'orden de '+name.toLowerCase(),'órdenes de '+name.toLowerCase(),en,en+' orders',{fem:1,...extra})}
for(const [id,name,cents,en,es] of [
 ['carnitas-plate','Carnitas',1199,'pork carnitas'],['arrachera-plate','Arrachera',1299,'grilled thin-cut skirt steak'],
 ['cecina-plate','Cecina',1299,'grilled salted steak'],['espaldilla','Bistec de espaldilla adobada',1199,'spicy seasoned thin-cut pork steak'],
 ['costilla','Costilla de res asada',1199,'grilled beef rib steak'],['chuleta','Chuleta ahumada',1099,'smoked pork chops'],
 ['pollo-asado','Pollo asado',999,'grilled chicken'],['chiles-rellenos','Chiles rellenos',999,'cheese-stuffed poblano peppers · Thu–Fri','chiles rellenos de queso · jueves y viernes'],
 ['alambre-pollo','Alambre de pollo',1099,'grilled chicken, onions, melted cheese'],['alambre-res','Alambre de res',1099,'grilled beef, onions, melted cheese'],
 ['alambre-mixto','Alambre mixto',1199,'grilled chicken and beef, onions, melted cheese'],['caldo-res','Caldo de res',999,'Mexican beef soup'],
 ['enchiladas-verdes','Enchiladas verdes',1099,'chicken enchiladas in green sauce'],['enchiladas-rojas','Enchiladas rojas',1099,'chicken enchiladas in red sauce'],
 ['pozole','Pozole',1099,'pork and hominy stew with onions, lettuce, lime and tostadas'],
 ['platillo-dia','Platillo del día',899,'daily special with rice and beans · ask what is available','especial del día con arroz y frijoles'],
 ['bistec-mexicana','Bistec a la mexicana',1099,'Mexican-style steak with rice and beans'],['milanesa-pollo','Milanesa de pollo',1099,'breaded chicken, rice, beans and salad'],
 ['huevos','Huevos al gusto',999,'eggs to order with rice and beans'],['menudo','Menudo',1099,'beef tripe soup with onions, cilantro, lime and tortillas']
])plate(id,'platillos',name,cents,en,es,id==='chiles-rellenos'?{days:[4,5]}:{});
for(const [id,name,cents,en] of [
 ['caldo-mariscos','Caldo de mariscos',1199,'seafood soup'],['camaron-chipotle','Camarones en chipotle',1199,'shrimp in chipotle sauce'],
 ['mojarra','Mojarra frita',1049,'fried tilapia'],['ceviche-camaron','Ceviche de camarón',1299,'shrimp cocktail with avocado and crackers'],
 ['ceviche-pescado','Ceviche de pescado',1299,'fish cocktail with avocado and crackers'],['caldo-camaron','Caldo de camarón',1199,'shrimp soup with onions, cilantro, lime and tortillas']
])plate(id,'mariscos',name,cents,en);
for(const [id,name,cents,en] of [
 ['barbacoa-borrego','Barbacoa de borrego',1299,'lamb barbacoa with rice, beans and tortillas'],
 ['barbacoa-res','Barbacoa de res',1299,'beef barbacoa with rice, beans and tortillas'],
 ['consome-borrego','Consomé de borrego',1299,'lamb soup with onions, cilantro, lime and tortillas'],
 ['birria','Birria',1299,'birria with onions, cilantro, lime and tortillas']
])plate(id,'weekend',name,cents,en,'viernes a domingo',{days:[5,6,0]});
for(const [id,name,cents,en] of [
 ['cheese-dip','Queso para dip',429,'cheese dip'],['chips-salsa','Chips y salsa para llevar',399,'chips and salsa to go'],
 ['rice-beans','Arroz y frijoles',349,'Mexican rice and refried beans'],['beans','Frijoles',229,'refried beans'],['rice','Arroz',229,'Mexican rice'],
 ['guac','Guacamole',449,'guacamole'],['tamales','Tamales',299,'tamales with sour cream and salsa; ask about filling']
])plate(id,'sides',name,cents,en);
for(const [id,name,en] of [['horchata','Horchata','sweet rice drink'],['tamarindo','Agua de tamarindo','tamarind drink'],['jamaica','Agua de jamaica','hibiscus drink']]){
 for(const [size,cents,es,enSize] of [['med',229,'mediana','medium'],['lg',299,'grande','large']])
  add(id+'-'+size,'drinks',name+' '+es,cents,en+' · '+enSize,es,name.toLowerCase()+' '+es,(id==='horchata'?'horchatas':name.toLowerCase().replace(/^agua/,'aguas'))+' '+(size==='lg'?'grandes':'medianas'),enSize+' '+en,enSize+' '+en+'s',{fem:1});
}
for(const [id,name,cents,en,one,many,fem] of [
 ['mex-coke','Coca-Cola mexicana (½ litro)',225,'Mexican Coke, half liter','Coca-Cola mexicana','Coca-Colas mexicanas',1],
 ['water','Agua embotellada',99,'bottled water','agua embotellada','aguas embotelladas',1],
 ['bottle','Bebida embotellada',199,'bottled drink','bebida embotellada','bebidas embotelladas',1],
 ['can','Bebida en lata',99,'canned drink','bebida en lata','bebidas en lata',1],['coffee','Café',189,'coffee','café','cafés',0]
])add(id,'drinks',name,cents,en,name.toLowerCase(),one,many,en,en+'s',{fem});
export const MENU=Object.freeze(rows);
export const CATALOG=Object.freeze(Object.fromEntries(rows.map(({id,name,priceCents,days})=>[id,{id,name,priceCents,...(days?{days}:{})}])));
