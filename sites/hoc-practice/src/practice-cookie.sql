-- Practice site only. A made up cookie shop, separate from the real Cookie Paradise record, with its own login. No real store, customer,
-- card or Shopify account is connected. The pretend driver has no login and never appears as a person.
alter table practice.people drop constraint people_role_check;
alter table practice.people add constraint people_role_check check(role in ('driver','host','merchant','robot')),add column merchant_id text references mt_private.hoc_merchants(slug);
insert into auth.users(id,email,email_confirmed_at) values('a0000000-0000-4000-8000-000000000021','cookie@practice.test',now()),('a0000000-0000-4000-8000-000000000029','robot@practice.test',now());
insert into mt_private.hoc_merchants(slug,name,pickup_address,intake_enabled) values('practice-cookie','Cookie Paradise (TEST ONLY)','Practice Cookie Counter, 200 Practice Street, Columbus, IN 47201',true);
insert into practice.people(user_id,code,role,merchant_id) values('a0000000-0000-4000-8000-000000000021','cookie','merchant','practice-cookie'),('a0000000-0000-4000-8000-000000000029','99','robot',null);
insert into mt_private.driver_invited(email) values('robot@practice.test');
insert into mt_private.hoc_merchant_staff values('practice-cookie','a0000000-0000-4000-8000-000000000021');
update mt_private.hoc_merchants set price_version='v2' where slug='practice-cookie';
update mt_private.hoc_merchants set payment_proof='signed' where slug='practice-cookie';
-- The pretend Shopify order for each request, so it can be sent again, refunded or cancelled.
create table practice.shopify_orders(order_id uuid primary key,body jsonb not null,created_at timestamptz not null default now());
