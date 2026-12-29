import test from 'node:test';
import assert from 'node:assert/strict';
import {createVault} from '../app/driver-vault.mjs';
test('browsers have no sign-in store',()=>{assert.equal(createVault(undefined),null);assert.equal(createVault({}),null)});
test('answers are matched by type, malformed ones ignored, and a cancelled unlock gives nothing',async()=>{
 const sent=[],bridge={postMessage:m=>sent.push(m)},vault=createVault(bridge),say=d=>bridge.onmessage({data:typeof d==='string'?d:JSON.stringify(d)});
 const status=vault.status();say('nope');say({type:'open',token:'stray'});say({type:'status',state:'saved'});assert.equal(await status,'saved');
 const odd=vault.status();say({type:'status',state:'surprise'});assert.equal(await odd,'unavailable');
 const first=vault.open(),second=vault.open();assert.equal(await first,null);say({type:'open',token:'refresh-1'});assert.equal(await second,'refresh-1');
 const cancelled=vault.open();say({type:'open',token:''});assert.equal(await cancelled,null);
 vault.save('abc');vault.clear();assert.deepEqual(sent.slice(-2),['save:abc','clear']);
});
