// Original illustrative photography, not actual photos of Mi Tierra's food.
// Explicit ID map keeps images paired with dishes if the menu order changes.
export const PHOTO_SHEETS=Object.freeze([
 ['asada','pastor','pollo','arrachera','chorizo','campechano','cabeza','cecina','pescado','tripa','lengua','barbacoa'],
 ['camaron','vegetales','cueritos','torta-asada','torta-pollo','torta-milanesa-pollo','torta-milanesa-res','torta-lengua','torta-cubana','torta-coreana','torta-hawaiana','torta-poblana'],
 ['burro-queso','burrito-asada','burrito-salsa-asada','burrito-pollo','burrito-salsa-pollo','burrito-chorizo','burrito-salsa-chorizo','burrito-lengua','burrito-cabeza','burrito-barbacoa','gordita-asada','quesadilla-asada'],
 ['quesadilla-grande-asada','gordita-chorizo','quesadilla-chorizo','quesadilla-grande-chorizo','gordita-pollo','quesadilla-pollo','quesadilla-grande-pollo','tostada-tinga','chimichanga','huarache-asada','huarache-lengua','empanada-tinga'],
 ['empanada-chicharron','sope','sope-tripa','sope-lengua','sope-arrachera','carnitas-plate','arrachera-plate','cecina-plate','espaldilla','costilla','chuleta','pollo-asado'],
 ['chiles-rellenos','alambre-pollo','alambre-res','alambre-mixto','caldo-res','enchiladas-verdes','enchiladas-rojas','pozole','platillo-dia','bistec-mexicana','milanesa-pollo','huevos'],
 ['menudo','caldo-mariscos','camaron-chipotle','mojarra','ceviche-camaron','ceviche-pescado','caldo-camaron','barbacoa-borrego','barbacoa-res','consome-borrego','birria','cheese-dip'],
 ['chips-salsa','rice-beans','beans','rice','guac','tamales','horchata-med','horchata-lg','tamarindo-med','tamarindo-lg','jamaica-med','jamaica-lg'],
 ['mex-coke','water','bottle','can','coffee']
]);
export const MENU_PHOTOS=Object.freeze(Object.fromEntries(PHOTO_SHEETS.flatMap((ids,i)=>{
 const columns=i===8?3:4,rows=i===8?2:3;
 return ids.map((id,j)=>[id,Object.freeze({src:'brand/menu/sheet-'+String(i+1).padStart(2,'0')+'.webp',columns,rows,x:j%columns,y:Math.floor(j/columns)})]);
})));
export function photoStyle(id){
 const p=MENU_PHOTOS[id];if(!p)return '';
 return `background-image:url('${p.src}');background-size:${p.columns*100}% ${p.rows*100}%;background-position:${p.x/(p.columns-1)*100}% ${p.y/(p.rows-1)*100}%`;
}
