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
export async function practiceSchema(){
 const read=u=>readFile(new URL(u,import.meta.url),'utf8'),parts=[AUTH];
 for(const f of FILES)parts.push(`-- ${f}.sql\n`+(await read(`../../mi-tierra/supabase/${f}.sql`)).replace(/^(begin|commit);[ \t]*$/gm,''));
 return [...parts,await read('./practice.sql')].join('\n');
}
