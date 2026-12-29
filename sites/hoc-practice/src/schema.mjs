// The app's own migrations, in the same order as sites/mi-tierra/tests/db/run.sh, as one file.
import {readFile} from 'node:fs/promises';
const FILES='schema catering security-hardening staff-allowlist staff-deny delivery driver-operations driver-pnl driver-mobile multi-merchant network-availability network-operations universal-payments multi-driver scheduled-dispatch driver-coverage-audit merchant-dispatch-modes hoc-pricing hoc-pay weekly-scorecard'.split(' ');
const AUTH=`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
grant anon,authenticated,service_role to current_user;
create schema auth;create table auth.users(id uuid primary key,email text not null,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth,public to anon,authenticated,service_role;grant execute on function auth.uid() to anon,authenticated,service_role;
alter default privileges in schema public grant all on tables to service_role;alter default privileges in schema public grant usage,select on sequences to service_role;
`;
const read=u=>readFile(new URL(u,import.meta.url),'utf8'),plain=s=>s.replace(/^(begin|commit);[ \t]*$/gm,'');
// Changes made after the first upload. The first file is already applied, so it must never change.
export const LATER=[['20261229160000_driver_tips','driver-tips'],['20261230010000_merchant_price','merchant-price-v2'],['20261230020000_merchant_proof','merchant-paid-proof'],['20261230030000_practice_cookie','practice-cookie']];
export const laterSql=f=>read(f.startsWith('practice-')?`./${f}.sql`:`../../mi-tierra/supabase/${f}.sql`).then(plain);
export async function practiceSchema(){
 const parts=[AUTH];
 for(const f of FILES)parts.push(`-- ${f}.sql\n`+plain(await read(`../../mi-tierra/supabase/${f}.sql`)));
 return [...parts,await read('./practice.sql')].join('\n');
}
