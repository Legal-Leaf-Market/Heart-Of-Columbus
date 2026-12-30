// Explicitly invoked, read-only Square Sandbox verification. Never use production credentials.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {readSquareCandidate} from '../netlify/lib/square-proof.mjs';
const fail = () => { console.error('Square sandbox proof failed; check configuration and sanitized hold reasons.'); process.exitCode=1; };
try {
 let deniedStatus;
 const rejected=await readSquareCandidate({binding:{mode:'sandbox',merchant:'sandbox-probe',squareMerchantId:'invalid',locationId:'invalid'},paymentId:'invalid',accessToken:'not-a-real-sandbox-token',fetchImpl:async (url,options)=>{const response=await fetch(url,options);deniedStatus=response.status;return response;}});
 assert.ok([401,403].includes(deniedStatus)); assert.equal(rejected.kind,'hold'); assert.equal(rejected.reason,'provider_unavailable'); assert.equal(rejected.dispatchAllowed,false);
 console.log('PASS: invalid sandbox credentials fail closed (HTTP '+deniedStatus+').');
 if(process.argv.includes('--negative-only')){console.log('Authenticated sandbox proof NOT RUN.');}
 else {
  const accessToken=process.env.SQUARE_SANDBOX_TOKEN, path=process.env.SQUARE_SANDBOX_FIXTURE;
  if(!accessToken||!path)throw Error('missing sandbox configuration');
  const {binding,quote,paymentId}=JSON.parse(await readFile(path,'utf8'));
  assert.equal(binding?.mode,'sandbox');
  const result=await readSquareCandidate({binding,quote,paymentId,accessToken});
  if(result.kind!=='verified_candidate'){console.error('Sandbox receipt held:',result.reason);throw Error('receipt not verified');}
  assert.equal(result.test,true);assert.equal(result.dispatchAllowed,false);assert.equal(result.total_cents,quote.total_cents);
  console.log('PASS: authenticated Square receipt reconciles to frozen quote; dispatch disabled.');
  const changed=await readSquareCandidate({binding,quote:{...quote,total_cents:quote.total_cents+1},paymentId,accessToken});
  assert.equal(changed.kind,'hold');assert.equal(changed.dispatchAllowed,false);
  console.log('PASS: same receipt with changed total cannot dispatch.');
 }
} catch { fail(); }
