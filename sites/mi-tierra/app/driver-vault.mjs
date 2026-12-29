// Talks to the Android app's encrypted sign-in store. Browsers do not have one, so there it stays off.
// The app gives the saved sign-in back only after the phone confirms a face, fingerprint or screen lock.
export function createVault(bridge){
 let waiting={};
 if(!bridge||typeof bridge.postMessage!=='function')return null;
 bridge.onmessage=event=>{
  let data;try{data=JSON.parse(event.data)}catch{return}
  const resolve=waiting[data?.type];if(!resolve)return;
  delete waiting[data.type];resolve(data);
 };
 const ask=type=>new Promise(resolve=>{waiting[type]?.({});waiting[type]=resolve;bridge.postMessage(type)});
 return {
  // 'saved', 'empty', or 'unavailable' when the phone has no screen lock.
  status:async()=>{const {state}=await ask('status');return ['saved','empty'].includes(state)?state:'unavailable'},
  // The saved sign-in, or null when the driver cancels or it cannot be read.
  open:async()=>{const {token}=await ask('open');return typeof token==='string'&&token?token:null},
  save(token){bridge.postMessage('save:'+token)},
  clear(){bridge.postMessage('clear')}
 };
}
