import test from 'node:test';
import assert from 'node:assert/strict';
import {createGpsSource} from '../app/driver-gps-source.mjs';
test('browser retains geolocation and native never falls back to browser',()=>{
 const geo={};assert.equal(createGpsSource({geolocation:geo}),geo);
 assert.equal(createGpsSource({native:true,geolocation:geo}),null);
});
test('native bridge filters malformed, stale, and invalid fixes; stops matching watches',()=>{
 const messages=[],fixes=[],errors=[],bridge={postMessage:m=>messages.push(m)};
 const source=createGpsSource({native:true,bridge});
 const id=source.watchPosition(p=>fixes.push(p),e=>errors.push(e));
 const deliver=d=>bridge.onmessage({data:JSON.stringify(d)});
 assert.deepEqual(messages,['start:1']);
 bridge.onmessage({data:'invalid'});
 deliver({id:2,type:'position',coords:{latitude:39,longitude:-85,accuracy:5},timestamp:10});
 deliver({id,type:'position',coords:{latitude:999,longitude:-85,accuracy:5},timestamp:10});
 assert.equal(fixes.length,0);
 const position={coords:{latitude:39,longitude:-85,accuracy:5},timestamp:10};
 deliver({id,type:'position',...position});assert.deepEqual(fixes,[position]);
 deliver({id,type:'error',code:3,message:'Waiting for fix',terminal:false});
 assert.deepEqual(errors,[{code:3,message:'Waiting for fix',terminal:false}]);
 source.clearWatch(id);assert.deepEqual(messages,['start:1','stop:1']);
 deliver({id,type:'position',...position});assert.equal(fixes.length,1);
 const id2=source.watchPosition(p=>fixes.push(p),e=>errors.push(e));
 deliver({id,type:'error',code:1,terminal:true});assert.equal(errors.length,1);
 deliver({id:id2,type:'error',code:1,message:'Permission denied',terminal:true});assert.equal(errors[1].terminal,true);
 source.clearWatch(id2);assert.equal(messages.at(-1),'stop:2');
});
test('starting a new native watch stops old one',()=>{
 const messages=[],bridge={postMessage:m=>messages.push(m)};
 const source=createGpsSource({native:true,bridge});
 source.watchPosition(()=>{},()=>{});source.watchPosition(()=>{},()=>{});
 assert.deepEqual(messages,['start:1','stop:1','start:2']);
});
