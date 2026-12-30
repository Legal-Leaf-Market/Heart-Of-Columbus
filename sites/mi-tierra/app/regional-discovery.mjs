// Regional chapters are another view of the existing filter, not a second state store.
export function chapterStats(chapter, visibleNames) {
  const matches=chapter.names.filter(name=>visibleNames.has(name));
  return {total:chapter.names.length, matches};
}

function init(){
  const $=id=>document.getElementById(id), root=$('regional-discovery'), filter=$('region'), search=$('search');
  if(!root||!filter||!search)return;
  const regions=[...document.querySelectorAll('.region[data-region]')];
  const chapters=regions.map(section=>({
    id:section.dataset.region,
    title:section.querySelector('.region-head h2'),
    description:section.querySelector('.region-head p'),
    cards:[...section.querySelectorAll('.state')],
  })).map(chapter=>({...chapter,names:chapter.cards.map(card=>card.querySelector('h3').textContent)}));
  if(chapters.length!==8||new Set(chapters.flatMap(c=>c.names)).size!==32)return;
  const tr=(en,es)=>document.documentElement.lang==='es'?es:en;
  const buttons=new Map();
  const choose=id=>{
    filter.value=id;
    filter.dispatchEvent(new Event('change',{bubbles:true}));
  };
  for(const chapter of chapters){
    const button=document.createElement('button');
    button.type='button';button.className='regional-chapter';button.dataset.region=chapter.id;
    const name=document.createElement('span');name.className='regional-label';
    const count=document.createElement('span');count.className='regional-count';
    button.append(name,count);
    button.addEventListener('click',()=>choose(chapter.id));
    $('regional-chapters').append(button);
    buttons.set(chapter.id,{button,name,count});
  }
  function refresh(){
    const current=filter.value;
    $('regional-all').setAttribute('aria-pressed',String(current==='all'));
    for(const chapter of chapters){
      const {button,name,count}=buttons.get(chapter.id);
      name.textContent=chapter.title.textContent;
      count.textContent=tr(chapter.names.length+' places',chapter.names.length+' entidades');
      button.setAttribute('aria-pressed',String(chapter.id===current));
    }
    const selected=chapters.find(chapter=>chapter.id===current);
    $('regional-preview').hidden=!selected;
    if(!selected)return;
    const shown=new Set(selected.cards.filter(card=>!card.hidden).map(card=>card.querySelector('h3').textContent));
    const stats=chapterStats(selected,shown);
    $('regional-preview-title').textContent=selected.title.textContent;
    $('regional-preview-description').textContent=selected.description.textContent;
    $('regional-preview-places').textContent=stats.matches.length?stats.matches.join(' · '):tr('No places match your current search.','Ninguna entidad coincide con tu búsqueda.');
    $('regional-map-link').disabled=!stats.matches.length;
  }
  $('regional-all').addEventListener('click',()=>choose('all'));
  $('regional-map-link').addEventListener('click',()=>{
    const control=$('map-state');
    if(!control||$('mexico-explorer').hidden)return;
    control.focus({preventScroll:true});
    control.scrollIntoView({block:'center',behavior:'instant'});
  });
  window.addEventListener('mt:culture-filter',refresh);
  refresh();root.hidden=false;
}
if(typeof document!=='undefined')init();
