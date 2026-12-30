import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const at=f=>new URL('../'+f,import.meta.url),read=f=>readFileSync(at(f),'utf8'),files=read('supabase/release-order.txt').trim().split('\n');
test('the release lists every new database file once, in the order the proof applies them',()=>{
 const run=[...read('tests/db/run.sh').matchAll(/< supabase\/([a-z0-9-]+)\.sql/g)].map(m=>m[1]);assert.deepEqual(run.slice(run.indexOf('universal-payments')+1),files);
 assert.deepEqual([...read('RELEASE.md').matchAll(/^\| \d+ \| ([a-z0-9-]+)\.sql/gm)].map(m=>m[1]),files);
 const main=['schema','catering','security-hardening','staff-allowlist','staff-deny','delivery','driver-operations','driver-pnl','driver-mobile','multi-merchant','network-availability','network-operations','universal-payments'];
 assert.deepEqual(readdirSync(at('supabase')).filter(f=>f.endsWith('.sql')).map(f=>f.slice(0,-4)).sort(),[...main,...files,'release-preflight','release-state','release-verify','test-money-preflight'].sort());
});
test('the bundle is one transaction and the checks only read',()=>{
 const r=spawnSync('bash',[fileURLToPath(at('supabase/release-bundle.sh'))],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.match(/^(begin|commit);$/gm).length,2);assert.deepEqual([...r.stdout.matchAll(/^-- file: (.+)\.sql$/gm)].map(m=>m[1]),files);
 for(const f of ['release-preflight','release-verify'])assert.match(read('supabase/'+f+'.sql'),/^begin transaction read only;[\s\S]*^rollback;\s*$/m);
 assert.match(read('supabase/release-state.sql'),/^begin transaction isolation level repeatable read read only;[\s\S]*^rollback;\s*$/m);
});
test('the check and the way back look for the same obstacles',()=>{
 const part=(f,n)=>{const m=read('supabase/'+f).match(new RegExp('^-- <'+n+'>\\n([\\s\\S]*?)^-- </'+n+'>','m'));assert.ok(m,f+' '+n);return m[1]};
 assert.equal(part('release-preflight.sql','located'),part('release-state.sql','located'));assert.ok(part('release-preflight.sql','before').includes(part('release-state.sql','located')));
 assert.match(read('supabase/release-rollback.sh'),/between before "\$here\/release-preflight\.sql"/);
});
