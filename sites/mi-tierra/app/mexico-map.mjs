import {MEXICO_MAP, MAP_VIEWBOX} from './mexico-map-data.mjs';
import {CULTURE} from './culture-data.mjs';

export const normalizeMapName = v => String(v??'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
export const mapStateMatch = (value, records=CULTURE) => records.find(r=>normalizeMapName(r.name)===normalizeMapName(value));
export function mapEntries(geo=MEXICO_MAP, records=CULTURE) {
  const entries=geo.filter(g=>g.name).map(g=>({geo:g,record:mapStateMatch(g.name,records)}));
  if(entries.length!==32||entries.some(e=>!e.record)||new Set(entries.map(e=>e.record.name)).size!==32||new Set(geo.map(g=>g.id)).size!==geo.length)return [];
  return entries;
}

function init(){
  const $=id=>document.getElementById(id), svg=$('mexico-map'), wrapper=$('mexico-explorer');
  if(!svg||!wrapper)return;
  const entries=mapEntries();if(!entries.length)return;
  const cards=new Map([...document.querySelectorAll('.region .state')].map(c=>[c.querySelector('h3').textContent,c]));
  if(entries.some(e=>!cards.has(e.record.name)))return;
  const select=$('map-state'), sheet=$('map-sheet'), content=$('map-detail-content'), detailAsk=$('map-ask');
  const mobile=matchMedia('(max-width: 760px)'), paths=new Map(), options=new Map();
  const ns='http://www.w3.org/2000/svg';
  const tr=(en,es)=>document.documentElement.lang==='es'?es:en;
  let selected='',focusName='',returnFocus=null,restore=true;
  const visible=name=>!cards.get(name)?.hidden&&!cards.get(name)?.closest('.region')?.hidden;
  const mode=()=>document.body.dataset.mode||'all';
  const set=(id,v)=>{$(id).textContent=v;};
  const available=()=>entries.map(e=>e.record.name).filter(visible);
  const safeSetUrl=name=>{
    try{const u=new URL(location.href);if(name)u.searchParams.set('state',name);else u.searchParams.delete('state');history.replaceState(history.state,'',u)}catch{}
  };
  svg.setAttribute('viewBox',MAP_VIEWBOX.join(' '));
  for(const g of MEXICO_MAP){
    const path=document.createElementNS(ns,'path');path.setAttribute('d',g.path);path.setAttribute('fill-rule','evenodd');
    if(!g.name){path.setAttribute('class','map-island');path.setAttribute('aria-hidden','true');svg.append(path);continue}
    const card=cards.get(g.name), region=card.closest('.region').dataset.region;
    path.setAttribute('class','map-shape');path.setAttribute('data-region',region);path.setAttribute('data-state',g.name);
    path.setAttribute('role','button');path.setAttribute('tabindex','-1');path.setAttribute('aria-label',g.name);path.setAttribute('aria-pressed','false');
    const title=document.createElementNS(ns,'title');title.textContent=g.name;path.append(title);
    path.addEventListener('click',()=>{if(visible(g.name))choose(g.name,path,true)});
    path.addEventListener('focus',()=>{focusName=g.name;syncPaths()});
    path.addEventListener('keydown',event=>{
      if(!visible(g.name))return;
      if(event.key==='Enter'||event.key===' '){event.preventDefault();choose(g.name,path,true);return}
      const names=available(),i=names.indexOf(g.name);let next;
      if(event.key==='ArrowRight'||event.key==='ArrowDown')next=names[(i+1)%names.length];
      else if(event.key==='ArrowLeft'||event.key==='ArrowUp')next=names[(i-1+names.length)%names.length];
      else if(event.key==='Home')next=names[0];else if(event.key==='End')next=names.at(-1);
      if(next){event.preventDefault();focusName=next;syncPaths();paths.get(next).focus()}
    });
    paths.set(g.name,path);svg.append(path);
  }
  for(const r of [...CULTURE].sort((a,b)=>a.name.localeCompare(b.name,'es'))){
    const option=document.createElement('option');option.value=r.name;option.textContent=r.name;select.append(option);options.set(r.name,option);
  }
  function syncPaths(){
    const names=available();
    if(!names.includes(focusName))focusName=names.includes(selected)?selected:names[0]||'';
    for(const [name,path] of paths){
      const enabled=visible(name);path.classList.toggle('map-muted',!enabled);path.classList.toggle('map-selected',name===selected);
      path.setAttribute('aria-disabled',String(!enabled));path.setAttribute('aria-pressed',String(name===selected));
      path.setAttribute('tabindex',enabled&&name===focusName?'0':'-1');
      options.get(name).hidden=!enabled;options.get(name).disabled=!enabled;
    }
    select.value=selected;
    svg.setAttribute('aria-label',tr('Map of Mexico, use arrow keys to explore and Enter to select','Mapa de México, usa las flechas para explorar y Enter para seleccionar'));
  }
  function draw(){
    const r=mapStateMatch(selected);
    $('map-placeholder').hidden=!!r;content.hidden=!r;
    if(!r)return;
    set('map-detail-region',tr(r.region,r.regionEs));set('map-detail-name',r.name);
    set('map-detail-dish',r.dish);set('map-detail-food',tr(r.food,r.foodEs));set('map-detail-music',tr(r.music,r.musicEs));
    $('map-detail-source').href=r.source;
    detailAsk.dataset.chapulinQuestion=(mode()==='food'?'Food of ':mode()==='music'?'Music of ':'Tell me about ')+r.name;
    detailAsk.dataset.chapulinQuestionEs=(mode()==='food'?'Comida de ':mode()==='music'?'Música de ':'Cuéntame sobre ')+r.name;
    set('map-sheet-title',r.name);
    const body=$('map-sheet-body');body.replaceChildren();
    for(const fact of content.querySelectorAll('.map-fact')){
      if((mode()==='food'&&fact.classList.contains('music-fact'))||(mode()==='music'&&fact.classList.contains('food-fact')))continue;
      const clone=fact.cloneNode(true);clone.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));clone.querySelectorAll('[data-es]').forEach(el=>el.removeAttribute('data-es'));body.append(clone);
    }
  }
  function closeSheet(restoreFocus=true){
    if(sheet.open){restore=restoreFocus;sheet.close()}
  }
  function choose(name,trigger,openSheet){
    if(name&&!visible(name))return;
    selected=name;focusName=name||focusName;safeSetUrl(name);syncPaths();draw();
    if(name&&openSheet&&mobile.matches&&typeof sheet.showModal==='function'){
      returnFocus=trigger;restore=true;if(!sheet.open)sheet.showModal();$('map-sheet-close').focus();
    }else if(!name)closeSheet();
  }
  function refresh(){
    if(selected&&!visible(selected)){selected='';safeSetUrl('');closeSheet()}
    syncPaths();draw();
  }
  select.addEventListener('change',()=>choose(select.value,select,true));
  $('map-clear').addEventListener('click',()=>{choose('',select,false);select.focus()});
  $('map-sheet-close').addEventListener('click',()=>closeSheet());
  sheet.addEventListener('close',()=>{if(restore&&returnFocus?.isConnected)returnFocus.focus({preventScroll:true});returnFocus=null;restore=true});
  sheet.addEventListener('click',event=>{if(event.target===sheet){const b=sheet.getBoundingClientRect();if(event.clientY<b.top||event.clientX<b.left||event.clientX>b.right||event.clientY>b.bottom)closeSheet()}});
  $('map-sheet-ask').addEventListener('click',()=>{closeSheet(false);detailAsk.click()});
  mobile.addEventListener('change',()=>{if(!mobile.matches)closeSheet()});
  window.addEventListener('mt:culture-filter',refresh);
  const initial=mapStateMatch(new URLSearchParams(location.search).get('state'));
  if(initial&&visible(initial.name))selected=initial.name;
  refresh();wrapper.hidden=false;
}
if(typeof document!=='undefined')init();
