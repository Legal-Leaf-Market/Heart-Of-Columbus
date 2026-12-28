// Small DOM helpers for HOC Driver. Text is always set as text, never as markup.
export const $=selector=>document.querySelector(selector);
export function h(tag,props={},...children){
 const node=document.createElement(tag);
 for(const [key,value] of Object.entries(props)){
  if(value===undefined||value===null||value===false)continue;
  if(key==='text')node.textContent=value;
  else if(key==='class')node.className=value;
  else if(key.startsWith('on'))node[key]=value;
  else node.setAttribute(key,value===true?'':value);
 }
 node.append(...children.filter(child=>child!==null&&child!==undefined&&child!==false));
 return node;
}
export const line=(label,value,className)=>h('div',{class:className},h('dt',{text:label}),h('dd',{text:value}));

let toastTimer=0;
export function toast(message,isError=false){
 const node=$('#toast');clearTimeout(toastTimer);
 node.textContent=message;node.classList.toggle('error',isError);node.classList.toggle('show',!!message);
 if(message)toastTimer=setTimeout(()=>node.classList.remove('show'),isError?7000:4000);
}

// One confirmation sheet. Resolves null when dismissed, otherwise read()'s value (or true).
export function ask({title,body='',ok='Confirm',cancel='Cancel',fields=[],read=()=>true}){
 const sheet=$('#sheet'),form=$('#sheet-form');
 if(sheet.open)return Promise.resolve(null);
 $('#sheet-title').textContent=title;$('#sheet-body').textContent=body;$('#sheet-body').hidden=!body;
 $('#sheet-error').textContent='';$('#sheet-ok').textContent=ok;$('#sheet-cancel').textContent=cancel;
 $('#sheet-fields').replaceChildren(...fields);
 return new Promise(resolve=>{
  let result=null;
  form.onsubmit=event=>{event.preventDefault();try{result=read(new FormData(form));sheet.close()}catch(error){$('#sheet-error').textContent=error.message}};
  $('#sheet-cancel').onclick=()=>sheet.close();
  sheet.onclose=()=>{$('#sheet-fields').replaceChildren();resolve(result)};
  sheet.showModal();
 });
}
export function closeSheets(){for(const node of document.querySelectorAll('dialog[open]'))node.close()}

const cell=value=>{const text=String(value);return /^[=+@\t]|^-(?![\d.])/.test(text)?`"'${text.replaceAll('"','""')}"`:/[",\n]/.test(text)?`"${text.replaceAll('"','""')}"`:text};
export function downloadCsv(name,rows){
 const url=URL.createObjectURL(new Blob([rows.map(row=>row.map(cell).join(',')).join('\n')+'\n'],{type:'text/csv'}));
 h('a',{href:url,download:name}).click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
