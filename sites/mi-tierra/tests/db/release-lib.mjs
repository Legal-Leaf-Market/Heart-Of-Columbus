// Shared by the two release rehearsals. Disposable database only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
export const DB='hoc_release',STAFF='00000000-0000-4000-8000-000000000001',DRIVER='00000000-0000-4000-8000-000000000004',OPERATOR='00000000-0000-4000-8000-000000000003';
// Windows tools end lines differently. Only there, and only in this test code, are line ends made the same.
export const lines=t=>process.platform==='win32'?t.replaceAll('\r\n','\n'):t;
export const here=f=>fileURLToPath(new URL('../../supabase/'+f,import.meta.url)),read=f=>lines(readFileSync(here(f),'utf8'));
export const FILES=read('release-order.txt').trim().split('\n'),BUNDLE=(()=>{const r=spawnSync('bash',[here('release-bundle.sh')],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return lines(r.stdout)})();
export const lit=v=>v===null?'null':typeof v==='number'||typeof v==='boolean'?String(v):`'${String(v).replaceAll("'","''")}'`;
export const proof=async(name,fn)=>{try{await fn();console.log('PASS release: '+name)}catch(e){console.log('FAIL release: '+name);throw e}};
export const listed=()=>[...read('release-preflight.sql').match(/replaced\(name\) as \(values([\s\S]*?)\n\)/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]).sort();
export const back=(file,state,...reviewed)=>{const r=spawnSync('bash',[here('release-rollback.sh'),file,state,...reviewed],{encoding:'utf8',maxBuffer:1e8});return {...r,stdout:lines(r.stdout)}};
const PERMISSIONS=`with o as (
 select 'relation' k,c.oid::regclass::text n,c.relowner own,coalesce(c.relacl,acldefault(case when c.relkind='S' then 's' else 'r' end::"char",c.relowner)) acl,c.relnamespace ns from pg_class c where c.relkind in ('r','p','v','m','S','f')
 union all select 'column',a.attrelid::regclass||'.'||a.attname,c.relowner,a.attacl,c.relnamespace from pg_attribute a join pg_class c on c.oid=a.attrelid where a.attacl is not null and not a.attisdropped
 union all select 'function',p.oid::regprocedure::text,p.proowner,coalesce(p.proacl,acldefault('f',p.proowner)),p.pronamespace from pg_proc p
 union all select 'type',t.oid::regtype::text,t.typowner,coalesce(t.typacl,acldefault('T',t.typowner)),t.typnamespace from pg_type t
 union all select 'schema',s.nspname::text,s.nspowner,coalesce(s.nspacl,acldefault('n',s.nspowner)),s.oid from pg_namespace s)
select concat_ws(' ',k,n,'owner',own::regrole,x.grantee::regrole,x.privilege_type,x.is_grantable,'from',x.grantor::regrole) from o left join lateral aclexplode(acl) x on true join pg_namespace s on s.oid=o.ns where s.nspname !~ '^pg_' and s.nspname<>'information_schema'
union all select concat_ws(' ','default',d.defaclrole::regrole,d.defaclnamespace::regnamespace,d.defaclobjtype,d.defaclacl) from pg_default_acl d order by 1`;
export function rig(argv,DB,OWNER='hoc_release_owner'){
 const at=argv.lastIndexOf('psql');assert.ok(at>=0);
 const PASSWORD=process.env.PGPASSWORD||'disposable',user=argv.lastIndexOf('-U')+1;assert.ok(user>at+1,'give psql its user with -U');
 // The owner signs in as itself, so it never borrows the rights of the superuser who set up the test.
 const go=(tool,db,flags,input,who=argv[user])=>{const line=argv.with(at,tool).with(user,who),r=spawnSync(line[0],[...line.slice(1),'-d',db,...flags],{input,encoding:'utf8',maxBuffer:1e8});if(r.status!==0)throw new Error((r.stderr||String(r.error)).trim());return lines(r.stdout)};
 const sql=(db,text)=>go('psql',db,['-v','ON_ERROR_STOP=1','-qAt'],text).trim(),owner=(db,text)=>go('psql',db,['-v','ON_ERROR_STOP=1','-qAt'],text,OWNER).trim();
 const dump=(db,flags=[])=>go('pg_dump',db,flags).split('\n').filter(l=>!/^\\(un)?restrict /.test(l)).join('\n');
 // Every permission with who gave it, every owner and every default permission, in all schemas. Nothing is evened out.
 const permissions=(db=DB)=>sql(db,PERMISSIONS);
 // The list saved with a snapshot, taken by the owner as RELEASE.md says.
 const state=(db=DB)=>go('psql',db,['-X','-q'],read('release-state.sql'),OWNER);
 const as=(db,who,name,a={})=>{const out=sql(db,`set request.jwt.claim.sub='${who}';set role authenticated;select to_jsonb(public.${name}(${Object.entries(a).map(([k,v])=>`${k}=>${lit(v)}`).join(',')}));`);return out?JSON.parse(out):null};
 const preflight=()=>owner(DB,read('release-preflight.sql')).split('\n').filter(Boolean).map(l=>{const p=l.split('|');return {kind:p[0],what:p.slice(1,-1).join('|'),n:Number(p.at(-1))}});
 const verify=(db=DB)=>owner(db,read('release-verify.sql')).split('\n').filter(Boolean).map(l=>l.split('|'));
 // Every function that exists before the release, with its body and who may call it.
 const functions=()=>Object.fromEntries(sql(DB,`select n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')|'||md5(pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','mt_private') and p.prokind='f'`).split('\n').map(l=>l.split('|')));
 // What the hosted availability functions answer, with the phone open, locked, unverified or expired.
 const answers=()=>{const say=[],see=label=>say.push([label,as(DB,STAFF,'mt_driver_presence'),as(DB,STAFF,'hoc_merchant_config',{p_merchant:'mi-tierra'}).driver_online]),set=q=>sql(DB,`update mt_private.driver_presence set ${q} where driver_id='${DRIVER}'`),old="heartbeat_at=now()-interval '10 minutes'";
  say.push(as(DB,DRIVER,'mt_driver_set_available',{p_available:true}));see('open');set(old);see('locked, verified');say.push(as(DB,DRIVER,'mt_driver_heartbeat'));see('woken');
  set(old+",background_until=now()-interval '1 minute'");see('background time over');say.push(as(DB,DRIVER,'mt_driver_heartbeat'));see('too late to wake');
  say.push(as(DB,DRIVER,'mt_driver_set_available',{p_available:true}));set(old);sql(DB,`update mt_private.driver_push_device set verified_at=null where driver_id='${DRIVER}'`);see('locked, not verified');sql(DB,`update mt_private.driver_push_device set verified_at=now() where driver_id='${DRIVER}'`);
  say.push(as(DB,DRIVER,'mt_driver_set_available',{p_available:false}));see('off');assert.throws(()=>as(DB,STAFF,'mt_driver_set_available',{p_available:true}),/Driver only/);return say};
 // A fresh database shaped like the hosted one: an ordinary owner, and another role with its own permissions in public.
 const fresh=(extra='')=>{sql('postgres',`do $$ declare r text;begin foreach r in array array['anon','authenticated','service_role'] loop if not exists(select 1 from pg_roles where rolname=r) then execute format('create role %I nologin%s',r,case when r='service_role' then ' bypassrls' else '' end);end if;end loop;if not exists(select 1 from pg_roles where rolname='hoc_release_owner') then create role hoc_release_owner;end if;alter role hoc_release_owner login bypassrls password ${lit(PASSWORD)};if not exists(select 1 from pg_roles where rolname='hoc_platform_admin') then create role hoc_platform_admin nologin;end if;end $$;`);sql('postgres',`create database ${DB} owner hoc_release_owner`);
  sql(DB,readFileSync(new URL('bootstrap.sql',import.meta.url),'utf8').split('\n').filter(l=>!/^(create role|\\)/.test(l)).join('\n')+`
grant usage on schema auth to hoc_release_owner;grant select,references on auth.users to hoc_release_owner;grant execute on function auth.uid() to hoc_release_owner;drop schema test cascade;grant create on schema public to hoc_platform_admin;alter default privileges for role hoc_platform_admin in schema public grant all on tables to service_role;
-- As broad as a hosting platform makes them, so a file that forgets to close something is seen.
alter default privileges for role hoc_release_owner in schema public grant all on tables to anon,authenticated,service_role;alter default privileges for role hoc_release_owner in schema public grant all on sequences to anon,authenticated,service_role;alter default privileges for role hoc_release_owner in schema public grant all on functions to anon,authenticated,service_role;`+extra);
 };
 return {go,sql,owner,dump,permissions,state,PASSWORD,as,preflight,verify,functions,answers,fresh};
}
