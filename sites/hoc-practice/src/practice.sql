-- Practice site only. Everyone here is invented. Applied once, after the app's own migrations.
create schema practice;
revoke all on schema practice from public;
create table practice.people(user_id uuid primary key references auth.users(id),code text not null unique,role text not null check(role in ('driver','host')));
create table practice.sessions(token_hash text primary key,user_id uuid not null references auth.users(id),kind text not null check(kind in ('access','refresh')),expires_at timestamptz not null);
create table practice.login_failures(email text not null,at timestamptz not null default now());
-- When each driver's app first received an offer. This is app traffic, not a phone notification.
create table practice.offer_seen(order_id uuid not null,attempt integer not null,driver_id uuid not null,seen_at timestamptz not null default clock_timestamp(),primary key(order_id,attempt,driver_id));
insert into auth.users(id,email,email_confirmed_at) values
 ('a0000000-0000-4000-8000-000000000001','driver01@practice.test',now()),('a0000000-0000-4000-8000-000000000002','driver02@practice.test',now()),('a0000000-0000-4000-8000-000000000003','driver03@practice.test',now()),
 ('a0000000-0000-4000-8000-000000000009','host@practice.test',now());
insert into practice.people values('a0000000-0000-4000-8000-000000000001','01','driver'),('a0000000-0000-4000-8000-000000000002','02','driver'),('a0000000-0000-4000-8000-000000000003','03','driver'),('a0000000-0000-4000-8000-000000000009','host','host');
delete from mt_private.driver_invited;
insert into mt_private.driver_invited(email) select u.email from auth.users u join practice.people p on p.user_id=u.id where p.role='driver';
insert into mt_private.hoc_network_operators values('a0000000-0000-4000-8000-000000000009');
-- No real restaurant takes part. Every real merchant stays switched off.
update mt_private.hoc_merchants set intake_enabled=false;
insert into mt_private.hoc_merchants(slug,name,pickup_address,intake_enabled) values('practice-kitchen','Practice Kitchen','Practice Kitchen, 100 Practice Street, Columbus, IN 47201',true);
insert into mt_private.hoc_merchant_staff values('practice-kitchen','a0000000-0000-4000-8000-000000000009');
update mt_private.hoc_pay_gate set sandbox_enabled=true;
