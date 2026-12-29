-- HOC Pay sandbox data layer. Apply after hoc-pricing. NOT APPROVED FOR PRODUCTION.
-- Every row is mode='sandbox' by constraint, and every RPC refuses to run until the
-- database owner turns on the gate below. A sandbox receipt is not money, so the gate
-- must stay off in any database that dispatches real drivers.
-- Never stored: card numbers, security codes, client secrets, API keys, webhook secrets.
-- Lock order everywhere: delivery, then consent, then attempt.
begin;
create table mt_private.hoc_pay_gate(
 one boolean primary key default true check(one),
 sandbox_enabled boolean not null default false,
 -- Closed by constraint until the dispatch and merchant approval guard exists and is proved.
 scheduled_enabled boolean not null default false check(not scheduled_enabled)
);
insert into mt_private.hoc_pay_gate default values;
create function mt_private.hoc_pay_on() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select sandbox_enabled from mt_private.hoc_pay_gate),false);
$$;
create function mt_private.hoc_pay_require_on() returns void language plpgsql stable security definer set search_path='' as $$
begin if not mt_private.hoc_pay_on() then raise exception 'HOC Pay sandbox is off' using errcode='42501';end if;end;$$;

-- Merchant to connected account. One account can never serve two merchants.
create table mt_private.hoc_pay_accounts(
 id uuid primary key default gen_random_uuid(),
 merchant_id text not null references mt_private.hoc_merchants(slug),
 provider text not null default 'stripe' check(provider='stripe'),
 mode text not null default 'sandbox' check(mode='sandbox'),
 platform_ref text not null check(platform_ref ~ '^acct_[A-Za-z0-9]{6,100}$'),
 account_ref text not null check(account_ref ~ '^acct_[A-Za-z0-9]{6,100}$' and account_ref<>platform_ref),
 bound_by uuid not null,
 bound_at timestamptz not null default now(),
 revoked_at timestamptz
);
create unique index hoc_pay_accounts_one_owner on mt_private.hoc_pay_accounts(provider,account_ref) where revoked_at is null;
create unique index hoc_pay_accounts_one_active on mt_private.hoc_pay_accounts(merchant_id,provider) where revoked_at is null;

create table mt_private.hoc_pay_customers(
 user_id uuid primary key references auth.users(id),
 provider text not null default 'stripe' check(provider='stripe'),
 mode text not null default 'sandbox' check(mode='sandbox'),
 customer_ref text check(customer_ref ~ '^cus_[A-Za-z0-9]{6,100}$'),
 created_at timestamptz not null default now(),
 unique(provider,customer_ref)
);
-- Exact wording a customer agreed to. A version is never edited, only replaced.
create table mt_private.hoc_pay_terms(
 version text primary key check(version ~ '^[a-z0-9.-]{1,40}$'),
 body text not null check(char_length(body) between 20 and 4000),
 is_current boolean not null default false,
 created_at timestamptz not null default now()
);
create unique index hoc_pay_terms_one_current on mt_private.hoc_pay_terms(is_current) where is_current;
insert into mt_private.hoc_pay_terms(version,body,is_current) values('sandbox-1',
 'SANDBOX TEST ONLY. I agree that Heart of Columbus may save this test card with its payment provider so I can choose it again at checkout. It is charged only when I confirm a specific order while I am checking out. I can remove it at any time.',true);
create table mt_private.hoc_pay_consents(
 id uuid primary key,
 user_id uuid not null references mt_private.hoc_pay_customers(user_id),
 terms_version text not null references mt_private.hoc_pay_terms(version),
 status text not null default 'pending' check(status in ('pending','active','revoked')),
 setup_ref text unique check(setup_ref ~ '^seti_[A-Za-z0-9]{6,100}$'),
 method_ref text unique check(method_ref ~ '^pm_[A-Za-z0-9]{6,100}$'),
 brand text check(brand ~ '^[a-z_]{2,30}$'),
 last4 text check(last4 ~ '^[0-9]{4}$'),
 exp_month integer check(exp_month between 1 and 12),
 exp_year integer check(exp_year between 2024 and 2100),
 agreed_at timestamptz not null default now(),
 activated_at timestamptz,
 revoked_at timestamptz,
 check(status<>'active' or (setup_ref is not null and method_ref is not null and brand is not null and last4 is not null and exp_month is not null and exp_year is not null and activated_at is not null)),
 check((status='revoked')=(revoked_at is not null))
);
create index hoc_pay_consents_user on mt_private.hoc_pay_consents(user_id);

-- Immutable delivery price snapshot, made from a server measured driving distance. It expires,
-- and it becomes an order only once.
create table mt_private.hoc_pay_delivery_quotes(
 id uuid primary key,
 user_id uuid not null,
 merchant_id text not null references mt_private.hoc_merchants(slug),
 cart_ref text not null check(cart_ref ~ '^[a-z0-9-]{1,40}$'),
 items jsonb not null check(jsonb_typeof(items)='array' and jsonb_array_length(items) between 1 and 25),
 subtotal_cents integer not null check(subtotal_cents>0),
 tax_cents integer not null check(tax_cents>=0),
 pickup_address text not null,
 address text not null,city text not null,state text not null check(state='IN'),zip text not null,notes text,
 distance_meters integer not null,
 price_version text not null default 'v2' check(price_version='v2'),
 tier text not null check(tier in ('on_demand','scheduled') and (tier='on_demand')=(distance_meters<=12070)),
 driver_fee_cents integer not null,
 hoc_fee_cents integer not null default 100 check(hoc_fee_cents=100),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '15 minutes',
 check(coalesce(driver_fee_cents=mt_private.hoc_driver_fee_v2(distance_meters),false))
);
create index hoc_pay_delivery_quotes_user on mt_private.hoc_pay_delivery_quotes(user_id,created_at);
-- Immutable server quote. This also records which signed in customer owns the order.
create table mt_private.hoc_pay_quotes(
 order_id uuid primary key,
 user_id uuid not null,
 merchant_id text not null references mt_private.hoc_merchants(slug),
 mode text not null default 'sandbox' check(mode='sandbox'),
 currency text not null default 'usd' check(currency='usd'),
 food_cents integer not null check(food_cents>0),
 tax_cents integer not null check(tax_cents>=0),
 driver_fee_cents integer not null check(driver_fee_cents>=0),
 hoc_fee_cents integer not null check(hoc_fee_cents=100),
 -- Optional and chosen by the customer. All of it is owed to the driver, never HOC revenue.
 tip_cents integer not null default 0 check(tip_cents between 0 and 20000),
 delivery_quote_id uuid unique references mt_private.hoc_pay_delivery_quotes(id),
 fee_cents integer not null generated always as (driver_fee_cents+hoc_fee_cents) stored,
 total_cents integer not null generated always as (food_cents+tax_cents+driver_fee_cents+hoc_fee_cents+tip_cents) stored check(total_cents<=2000000),
 created_at timestamptz not null default now()
);
create table mt_private.hoc_pay_attempts(
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references mt_private.hoc_pay_quotes(order_id),
 user_id uuid not null,
 merchant_id text not null,
 consent_id uuid not null references mt_private.hoc_pay_consents(id),
 binding_id uuid not null references mt_private.hoc_pay_accounts(id),
 provider text not null default 'stripe' check(provider='stripe'),
 mode text not null default 'sandbox' check(mode='sandbox'),
 account_ref text not null,
 total_cents integer not null,
 fee_cents integer not null,
 tip_cents integer not null default 0,
 state text not null default 'created' check(state in ('created','provider_pending','intent_ready','review','succeeded','canceled')),
 started_at timestamptz,
 clone_ref text check(clone_ref ~ '^pm_[A-Za-z0-9]{6,100}$'),
 intent_ref text check(intent_ref ~ '^pi_[A-Za-z0-9]{6,100}$'),
 charge_ref text check(charge_ref ~ '^(ch|py)_[A-Za-z0-9]{6,100}$'),
 cancel_requested boolean not null default false,
 refunded_cents integer not null default 0,
 fee_refunded_cents integer not null default 0,
 tip_refunded_cents integer not null default 0,
 dispute text not null default 'none' check(dispute in ('none','open','won','lost')),
 observed_at timestamptz,
 hold text check(hold in ('refund_due','partial_refund','refunded','dispute')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(provider,account_ref,intent_ref),
 unique(provider,account_ref,charge_ref),
 check(refunded_cents between 0 and total_cents and fee_refunded_cents between 0 and fee_cents and tip_refunded_cents between 0 and tip_cents),
 check(state<>'intent_ready' or intent_ref is not null),
 check(state<>'succeeded' or (intent_ref is not null and charge_ref is not null)),
 check(state='created' or state='canceled' or started_at is not null)
);
-- The database, not provider idempotency expiry, is what prevents a second charge.
create unique index hoc_pay_attempts_one_open on mt_private.hoc_pay_attempts(order_id) where state<>'canceled';
create index hoc_pay_attempts_consent on mt_private.hoc_pay_attempts(consent_id);

create table mt_private.hoc_pay_events(
 provider text not null default 'stripe' check(provider='stripe'),
 account_ref text not null,
 event_ref text not null check(event_ref ~ '^evt_[A-Za-z0-9]{6,100}$'),
 event_type text not null check(event_type ~ '^[a-z_.]{3,80}$'),
 object_ref text not null check(object_ref ~ '^[a-z]{2,10}_[A-Za-z0-9]{6,100}$'),
 body_hash text not null check(body_hash ~ '^[0-9a-f]{64}$'),
 received_at timestamptz not null default now(),
 finished_at timestamptz,
 outcome text check(outcome in ('applied','ignored','held')),
 primary key(provider,account_ref,event_ref),
 check((finished_at is null)=(outcome is null))
);

-- HOC's own books only. Merchant sales and tax money never enters this ledger.
create table mt_private.hoc_pay_journals(
 id uuid primary key default gen_random_uuid(),
 source_key text not null unique,
 merchant_id text not null references mt_private.hoc_merchants(slug),
 order_id uuid,
 kind text not null check(kind in ('fee_collected','fee_refund','delivered_automatic','delivered_weekly','weekly_settlement')),
 created_at timestamptz not null default now()
);
create table mt_private.hoc_pay_entries(
 journal_id uuid not null references mt_private.hoc_pay_journals(id),
 account text not null check(account in ('processor_balance','deferred_delivery','driver_payable','hoc_fee_revenue','fee_refund_cost','merchant_receivable','settlement_cash','deferred_tip','driver_tip_payable','tip_refund_cost')),
 cents integer not null check(cents<>0), -- debit positive, credit negative
 primary key(journal_id,account)
);

create function mt_private.hoc_pay_no_change() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Record is permanent' using errcode='42501';end;$$;
create trigger hoc_pay_delivery_quotes_permanent before update or delete on mt_private.hoc_pay_delivery_quotes for each row execute function mt_private.hoc_pay_no_change();
create trigger hoc_pay_quotes_permanent before update or delete on mt_private.hoc_pay_quotes for each row execute function mt_private.hoc_pay_no_change();
create trigger hoc_pay_journals_permanent before update or delete on mt_private.hoc_pay_journals for each row execute function mt_private.hoc_pay_no_change();
create trigger hoc_pay_entries_permanent before update or delete on mt_private.hoc_pay_entries for each row execute function mt_private.hoc_pay_no_change();
create trigger hoc_pay_attempts_no_delete before delete on mt_private.hoc_pay_attempts for each row execute function mt_private.hoc_pay_no_change();
create trigger hoc_pay_events_no_delete before delete on mt_private.hoc_pay_events for each row execute function mt_private.hoc_pay_no_change();

create function mt_private.hoc_pay_attempt_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if (new.id,new.order_id,new.user_id,new.merchant_id,new.consent_id,new.binding_id,new.provider,new.mode,new.account_ref,new.total_cents,new.fee_cents,new.tip_cents,new.created_at)
    is distinct from (old.id,old.order_id,old.user_id,old.merchant_id,old.consent_id,old.binding_id,old.provider,old.mode,old.account_ref,old.total_cents,old.fee_cents,old.tip_cents,old.created_at)
  or (old.started_at is not null and new.started_at is distinct from old.started_at)
  or (old.clone_ref is not null and new.clone_ref is distinct from old.clone_ref)
  or (old.intent_ref is not null and new.intent_ref is distinct from old.intent_ref)
  or (old.charge_ref is not null and new.charge_ref is distinct from old.charge_ref)
  or (old.cancel_requested and not new.cancel_requested) then raise exception 'Payment attempt is immutable' using errcode='42501';end if;
 if new.state is distinct from old.state and not (
   (old.state='created' and new.state in ('provider_pending','canceled')) or
   (old.state='provider_pending' and new.state in ('intent_ready','review')) or
   (old.state='review' and new.state in ('intent_ready','canceled')) or
   (old.state='intent_ready' and new.state in ('succeeded','canceled'))) then raise exception 'Payment state change not allowed' using errcode='42501';end if;
 new.updated_at:=now();return new;
end;$$;
create trigger hoc_pay_attempt_guard before update on mt_private.hoc_pay_attempts for each row execute function mt_private.hoc_pay_attempt_guard();
create function mt_private.hoc_pay_consent_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if (new.id,new.user_id,new.terms_version,new.agreed_at) is distinct from (old.id,old.user_id,old.terms_version,old.agreed_at)
  or (old.setup_ref is not null and new.setup_ref is distinct from old.setup_ref) or (old.method_ref is not null and new.method_ref is distinct from old.method_ref)
  or old.status='revoked' or (old.status='active' and new.status='pending') then raise exception 'Consent record is immutable' using errcode='42501';end if;
 return new;
end;$$;
create trigger hoc_pay_consent_guard before update on mt_private.hoc_pay_consents for each row execute function mt_private.hoc_pay_consent_guard();

-- Automated receipts carry their own provenance and never borrow a staff identity.
alter table public.mi_tierra_deliveries add column payment_attempt_id uuid;
alter table public.mi_tierra_deliveries drop constraint hoc_payment_confirmation_shape;
alter table public.mi_tierra_deliveries add constraint hoc_payment_confirmation_shape check (
 (payment_status='confirmed' and payment_provider is not null and payment_reference is not null and payment_total_cents is not null
  and payment_total_cents>0 and payment_delivery_cents is not null and payment_delivery_cents=driver_fee_cents+hoc_fee_cents
  and payment_confirmed_at is not null and num_nonnulls(payment_confirmed_by,payment_attempt_id)=1
  and (payment_attempt_id is null or payment_provider='stripe'))
 or (payment_status<>'confirmed' and payment_provider is null and payment_reference is null and payment_total_cents is null
  and payment_delivery_cents is null and payment_confirmed_at is null and payment_confirmed_by is null and payment_attempt_id is null)
);

create function mt_private.hoc_pay_post(p_key text,p_merchant text,p_order uuid,p_kind text,p_lines jsonb) returns boolean language plpgsql security definer set search_path='' as $$
declare j uuid;
begin
 if (select coalesce(sum(value::integer),1) from jsonb_each_text(p_lines))<>0 then raise exception 'Ledger entry does not balance';end if;
 insert into mt_private.hoc_pay_journals(source_key,merchant_id,order_id,kind) values(p_key,p_merchant,p_order,p_kind) on conflict(source_key) do nothing returning id into j;
 if j is null then return false;end if;
 insert into mt_private.hoc_pay_entries(journal_id,account,cents) select j,key,value::integer from jsonb_each_text(p_lines) where value::integer<>0;
 return true;
end;$$;

create function mt_private.hoc_pay_bind_merchant(p_actor uuid,p_merchant text,p_platform text,p_account text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a mt_private.hoc_pay_accounts;
begin
 perform mt_private.hoc_pay_require_on();
 -- Same membership rule as hoc_staff_for, for a named actor instead of the caller.
 if not exists(select 1 from auth.users u where u.id=p_actor and u.email_confirmed_at is not null and (case when p_merchant='mi-tierra'
   then exists(select 1 from public.mi_tierra_staff s where s.user_id=u.id) or exists(select 1 from mt_private.staff_invited i where i.email=lower(u.email))
   else exists(select 1 from mt_private.hoc_merchant_staff s where s.merchant_id=p_merchant and s.user_id=u.id) end)) then raise exception 'Merchant connection unavailable' using errcode='42501';end if;
 -- A merchant that disconnected may come back with the same account, as a new row. Earlier
 -- payments keep their own row. An account never moves to a second merchant, even after that.
 perform pg_advisory_xact_lock(hashtextextended('hoc_pay_account:'||p_account,0));
 if exists(select 1 from mt_private.hoc_pay_accounts where account_ref=p_account and merchant_id<>p_merchant) then raise exception 'Account belongs to another merchant' using errcode='42501';end if;
 select * into a from mt_private.hoc_pay_accounts where merchant_id=p_merchant and revoked_at is null for update;
 if found then
  if a.account_ref<>p_account or a.platform_ref<>p_platform then raise exception 'Merchant already connected to another account';end if;
 else insert into mt_private.hoc_pay_accounts(merchant_id,platform_ref,account_ref,bound_by) values(p_merchant,p_platform,p_account,p_actor) returning * into a;end if;
 return jsonb_build_object('binding_id',a.id,'account',a.account_ref);
end;$$;
create function mt_private.hoc_pay_unbind_account(p_account text) returns jsonb language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 perform mt_private.hoc_pay_require_on();
 update mt_private.hoc_pay_accounts set revoked_at=now() where account_ref=p_account and revoked_at is null;get diagnostics n=row_count;
 return jsonb_build_object('revoked',n);
end;$$;

create function mt_private.hoc_pay_customer(p_user uuid,p_customer text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare c mt_private.hoc_pay_customers;
begin
 perform mt_private.hoc_pay_require_on();
 if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null) then raise exception 'Verified customer required' using errcode='42501';end if;
 insert into mt_private.hoc_pay_customers(user_id) values(p_user) on conflict do nothing;
 select * into strict c from mt_private.hoc_pay_customers where user_id=p_user for update;
 if p_customer is not null and c.customer_ref is null then update mt_private.hoc_pay_customers set customer_ref=p_customer where user_id=p_user returning * into c;end if;
 -- A racing duplicate loses: the stored customer always wins.
 return jsonb_build_object('customer',c.customer_ref);
end;$$;
create function mt_private.hoc_pay_start_consent(p_user uuid,p_consent uuid,p_terms text) returns jsonb language plpgsql security definer set search_path='' as $$
declare c mt_private.hoc_pay_consents;cust text;
begin
 perform mt_private.hoc_pay_require_on();
 select customer_ref into cust from mt_private.hoc_pay_customers where user_id=p_user;
 if cust is null then raise exception 'Verified customer required' using errcode='42501';end if;
 if not exists(select 1 from mt_private.hoc_pay_terms where version=p_terms and is_current) then raise exception 'Current card terms must be accepted';end if;
 insert into mt_private.hoc_pay_consents(id,user_id,terms_version) values(p_consent,p_user,p_terms) on conflict(id) do nothing;
 select * into strict c from mt_private.hoc_pay_consents where id=p_consent;
 if c.user_id<>p_user or c.terms_version<>p_terms or c.status<>'pending' then raise exception 'Consent unavailable' using errcode='42501';end if;
 return jsonb_build_object('consent_id',c.id,'customer',cust,'setup',c.setup_ref);
end;$$;
create function mt_private.hoc_pay_consent(p_user uuid,p_consent uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 perform mt_private.hoc_pay_require_on();
 select jsonb_build_object('consent_id',c.id,'customer',u.customer_ref,'setup',c.setup_ref,'status',c.status) into r from mt_private.hoc_pay_consents c join mt_private.hoc_pay_customers u using(user_id) where c.id=p_consent and c.user_id=p_user and c.status<>'revoked' and c.setup_ref is not null;
 if r is null then raise exception 'Consent unavailable' using errcode='42501';end if;
 return r;
end;$$;
create function mt_private.hoc_pay_attach_setup(p_user uuid,p_consent uuid,p_setup text) returns void language plpgsql security definer set search_path='' as $$
declare c mt_private.hoc_pay_consents;
begin
 perform mt_private.hoc_pay_require_on();
 select * into c from mt_private.hoc_pay_consents where id=p_consent and user_id=p_user for update;
 if not found or c.status<>'pending' or (c.setup_ref is not null and c.setup_ref<>p_setup) then raise exception 'Consent unavailable' using errcode='42501';end if;
 update mt_private.hoc_pay_consents set setup_ref=p_setup where id=p_consent;
end;$$;
-- Called only after the server has retrieved a succeeded setup for this exact customer.
create function mt_private.hoc_pay_activate_consent(p_user uuid,p_consent uuid,p_setup text,p_customer text,p_method text,p_brand text,p_last4 text,p_exp_month integer,p_exp_year integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare c mt_private.hoc_pay_consents;
begin
 perform mt_private.hoc_pay_require_on();
 select * into c from mt_private.hoc_pay_consents where id=p_consent and user_id=p_user for update;
 if not found or c.setup_ref is distinct from p_setup or p_setup is null or c.status='revoked'
  or not exists(select 1 from mt_private.hoc_pay_customers where user_id=p_user and customer_ref=p_customer) then raise exception 'Consent unavailable' using errcode='42501';end if;
 if c.status='active' then
  if c.method_ref<>p_method then raise exception 'Consent unavailable' using errcode='42501';end if;
 else update mt_private.hoc_pay_consents set status='active',method_ref=p_method,brand=p_brand,last4=p_last4,exp_month=p_exp_month,exp_year=p_exp_year,activated_at=now() where id=p_consent;end if;
 return jsonb_build_object('consent_id',p_consent,'status','active');
end;$$;
-- Provider copies of a card are independent, so revoking must also stop open attempts.
create function mt_private.hoc_pay_revoke_consent(p_user uuid,p_consent uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare c mt_private.hoc_pay_consents;
begin
 perform mt_private.hoc_pay_require_on();
 select * into c from mt_private.hoc_pay_consents where id=p_consent and user_id=p_user for update;
 if not found then raise exception 'Consent unavailable' using errcode='42501';end if;
 if c.status<>'revoked' then update mt_private.hoc_pay_consents set status='revoked',revoked_at=now() where id=p_consent;end if;
 update mt_private.hoc_pay_attempts set state='canceled',cancel_requested=true where consent_id=p_consent and state='created';
 update mt_private.hoc_pay_attempts set cancel_requested=true where consent_id=p_consent and state in ('provider_pending','intent_ready','review') and not cancel_requested;
 return jsonb_build_object('method',c.method_ref,'cancel',coalesce((select jsonb_agg(jsonb_build_object('attempt_id',id,'account',account_ref,'intent',intent_ref)) from mt_private.hoc_pay_attempts where consent_id=p_consent and state in ('provider_pending','intent_ready','review')),'[]'::jsonb));
end;$$;

create function mt_private.hoc_pay_quote(p_user uuid,p_order uuid,p_tax_cents integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries;o public.mi_tierra_orders;q mt_private.hoc_pay_quotes;
begin
 perform mt_private.hoc_pay_require_on();
 if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null) then raise exception 'Verified customer required' using errcode='42501';end if;
 select * into d from public.mi_tierra_deliveries where order_id=p_order for update;
 if not found then raise exception 'Order is not payable';end if;
 select * into strict o from public.mi_tierra_orders where id=p_order;
 select * into q from mt_private.hoc_pay_quotes where order_id=p_order;
 if found then
  if q.user_id<>p_user or q.tax_cents<>p_tax_cents then raise exception 'Order quote already fixed' using errcode='42501';end if;
 else
  if d.status not in ('new','accepted') or d.payment_status<>'awaiting' then raise exception 'Order is not payable';end if;
  insert into mt_private.hoc_pay_quotes(order_id,user_id,merchant_id,food_cents,tax_cents,driver_fee_cents,hoc_fee_cents) values(p_order,p_user,o.merchant_id,o.subtotal_cents,p_tax_cents,d.driver_fee_cents,d.hoc_fee_cents) returning * into q;
 end if;
 return jsonb_build_object('order_id',q.order_id,'merchant',q.merchant_id,'food_cents',q.food_cents,'tax_cents',q.tax_cents,'driver_fee_cents',q.driver_fee_cents,'hoc_fee_cents',q.hoc_fee_cents,'fee_cents',q.fee_cents,'tip_cents',q.tip_cents,'total_cents',q.total_cents);
end;$$;

create function mt_private.hoc_pay_attempt_json(a mt_private.hoc_pay_attempts) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('attempt_id',a.id,'order_id',a.order_id,'user_id',a.user_id,'merchant',a.merchant_id,'account',a.account_ref,'state',a.state,'total_cents',a.total_cents,'fee_cents',a.fee_cents,'tip_cents',a.tip_cents,
  'clone',a.clone_ref,'intent',a.intent_ref,'charge',a.charge_ref,'started_at',a.started_at,'cancel_requested',a.cancel_requested,'hold',a.hold,'refunded_cents',a.refunded_cents,'fee_refunded_cents',a.fee_refunded_cents,'tip_refunded_cents',a.tip_refunded_cents,'dispute',a.dispute);
$$;
create function mt_private.hoc_pay_consent_usable(p_user uuid,p_consent uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from mt_private.hoc_pay_consents c join mt_private.hoc_pay_terms t on t.version=c.terms_version and t.is_current
  where c.id=p_consent and c.user_id=p_user and c.status='active' and make_date(c.exp_year,c.exp_month,1)+interval '1 month'>now());
$$;
create function mt_private.hoc_pay_claim(p_user uuid,p_order uuid,p_consent uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries;q mt_private.hoc_pay_quotes;b mt_private.hoc_pay_accounts;a mt_private.hoc_pay_attempts;food integer;
begin
 perform mt_private.hoc_pay_require_on();
 select * into d from public.mi_tierra_deliveries where order_id=p_order for update;
 select * into q from mt_private.hoc_pay_quotes where order_id=p_order and user_id=p_user;
 if d.order_id is null or q.order_id is null then raise exception 'Order is not payable' using errcode='42501';end if;
 -- Refuse before any charge. A scheduled order also needs the verified plan that the dispatch
 -- lane owns, and a card must never be charged for an order that lane would then turn away.
 if d.distance_meters>12070 then raise exception 'Scheduled delivery is closed';end if;
 select subtotal_cents into strict food from public.mi_tierra_orders where id=p_order;
 perform 1 from mt_private.hoc_pay_consents where id=p_consent for share;
 if not mt_private.hoc_pay_consent_usable(p_user,p_consent) then raise exception 'Saved card is not usable' using errcode='42501';end if;
 if d.status not in ('new','accepted','ready') or d.payment_status not in ('awaiting','link_sent')
  or (food,d.driver_fee_cents,d.hoc_fee_cents) is distinct from (q.food_cents,q.driver_fee_cents,q.hoc_fee_cents) then raise exception 'Order is not payable';end if;
 select * into a from mt_private.hoc_pay_attempts where order_id=p_order and state<>'canceled' for update;
 if found then
  if a.consent_id<>p_consent or a.cancel_requested or a.state in ('review','succeeded') then raise exception 'Finish or cancel the earlier payment first';end if;
  return mt_private.hoc_pay_attempt_json(a);
 end if;
 select * into b from mt_private.hoc_pay_accounts where merchant_id=q.merchant_id and revoked_at is null for share;
 if not found then raise exception 'Merchant is not connected';end if;
 insert into mt_private.hoc_pay_attempts(order_id,user_id,merchant_id,consent_id,binding_id,account_ref,total_cents,fee_cents,tip_cents) values(p_order,p_user,q.merchant_id,p_consent,b.id,b.account_ref,q.total_cents,q.fee_cents,q.tip_cents) returning * into a;
 return mt_private.hoc_pay_attempt_json(a);
end;$$;
-- Commit this before contacting the provider. After 23 hours without a stored intent the
-- provider may have forgotten the key, so the attempt is parked instead of retried.
create function mt_private.hoc_pay_begin(p_user uuid,p_attempt uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a mt_private.hoc_pay_attempts;d public.mi_tierra_deliveries;act text;
begin
 perform mt_private.hoc_pay_require_on();
 select * into a from mt_private.hoc_pay_attempts where id=p_attempt and user_id=p_user;
 if not found then raise exception 'Payment unavailable' using errcode='42501';end if;
 select * into d from public.mi_tierra_deliveries where order_id=a.order_id for update;
 perform 1 from mt_private.hoc_pay_consents where id=a.consent_id for share;
 select * into strict a from mt_private.hoc_pay_attempts where id=p_attempt for update;
 if a.state='provider_pending' and a.intent_ref is null and a.started_at<=now()-interval '23 hours' then
  update mt_private.hoc_pay_attempts set state='review' where id=p_attempt returning * into a;
 end if;
 if a.state='review' then return mt_private.hoc_pay_attempt_json(a)||jsonb_build_object('action','review');end if;
 if a.cancel_requested or a.state not in ('created','provider_pending','intent_ready') or d.order_id is null
  or d.status not in ('new','accepted','ready') or d.payment_status not in ('awaiting','link_sent')
  or not mt_private.hoc_pay_consent_usable(p_user,a.consent_id)
  or not exists(select 1 from mt_private.hoc_pay_accounts where id=a.binding_id and revoked_at is null) then raise exception 'Payment unavailable' using errcode='42501';end if;
 if a.state='created' then update mt_private.hoc_pay_attempts set state='provider_pending',started_at=now() where id=p_attempt returning * into a;end if;
 act:=case when a.intent_ref is null then 'create' else 'resume' end;
 return mt_private.hoc_pay_attempt_json(a)||jsonb_build_object('action',act,'method',(select method_ref from mt_private.hoc_pay_consents where id=a.consent_id),'customer',(select customer_ref from mt_private.hoc_pay_customers where user_id=p_user));
end;$$;
create function mt_private.hoc_pay_attach(p_attempt uuid,p_account text,p_clone text,p_intent text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare a mt_private.hoc_pay_attempts;
begin
 perform mt_private.hoc_pay_require_on();
 select * into a from mt_private.hoc_pay_attempts where id=p_attempt and account_ref=p_account for update;
 if not found or a.state not in ('provider_pending','review','intent_ready') or (p_clone is null and p_intent is null)
  or (a.clone_ref is not null and p_clone is not null and a.clone_ref<>p_clone) or (a.intent_ref is not null and p_intent is not null and a.intent_ref<>p_intent)
  then raise exception 'Payment reference conflict' using errcode='42501';end if;
 update mt_private.hoc_pay_attempts set clone_ref=coalesce(clone_ref,p_clone),intent_ref=coalesce(intent_ref,p_intent),
  state=case when p_intent is not null then 'intent_ready' else state end where id=p_attempt returning * into a;
 return mt_private.hoc_pay_attempt_json(a);
end;$$;
create function mt_private.hoc_pay_request_cancel(p_user uuid,p_attempt uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a mt_private.hoc_pay_attempts;
begin
 perform mt_private.hoc_pay_require_on();
 select * into a from mt_private.hoc_pay_attempts where id=p_attempt and user_id=p_user for update;
 if not found or a.state='succeeded' then raise exception 'Payment unavailable' using errcode='42501';end if;
 if a.state='created' then update mt_private.hoc_pay_attempts set state='canceled',cancel_requested=true where id=p_attempt returning * into a;
 elsif a.state<>'canceled' then update mt_private.hoc_pay_attempts set cancel_requested=true where id=p_attempt returning * into a;end if;
 return mt_private.hoc_pay_attempt_json(a);
end;$$;
-- Requires the provider to have reported this exact intent canceled.
create function mt_private.hoc_pay_canceled(p_attempt uuid,p_account text,p_intent text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a mt_private.hoc_pay_attempts;
begin
 perform mt_private.hoc_pay_require_on();
 select * into a from mt_private.hoc_pay_attempts where id=p_attempt and account_ref=p_account and intent_ref=p_intent for update;
 if not found or a.state not in ('intent_ready','canceled') then raise exception 'Payment unavailable' using errcode='42501';end if;
 if a.state<>'canceled' then update mt_private.hoc_pay_attempts set state='canceled' where id=p_attempt returning * into a;end if;
 return mt_private.hoc_pay_attempt_json(a);
end;$$;
-- A parked attempt may close only after the server listed the merchant's intents and found
-- none for it. Any unseen intent is unpayable: its client secret never left the provider.
create function mt_private.hoc_pay_resolve_absent(p_attempt uuid,p_account text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a mt_private.hoc_pay_attempts;
begin
 perform mt_private.hoc_pay_require_on();
 select * into a from mt_private.hoc_pay_attempts where id=p_attempt and account_ref=p_account for update;
 if not found or a.state<>'review' or a.intent_ref is not null or a.started_at>now()-interval '24 hours' then raise exception 'Payment unavailable' using errcode='42501';end if;
 update mt_private.hoc_pay_attempts set state='canceled' where id=p_attempt returning * into a;
 return mt_private.hoc_pay_attempt_json(a);
end;$$;

create function mt_private.hoc_pay_receive_event(p_account text,p_event text,p_type text,p_object text,p_hash text) returns text language plpgsql security definer set search_path='' as $$
declare e mt_private.hoc_pay_events;
begin
 perform mt_private.hoc_pay_require_on();
 if not exists(select 1 from mt_private.hoc_pay_accounts where p_account in (account_ref,platform_ref)) then raise exception 'Unknown payment account' using errcode='42501';end if;
 insert into mt_private.hoc_pay_events(account_ref,event_ref,event_type,object_ref,body_hash) values(p_account,p_event,p_type,p_object,p_hash) on conflict do nothing;
 if found then return 'new';end if;
 select * into strict e from mt_private.hoc_pay_events where account_ref=p_account and event_ref=p_event;
 if (e.event_type,e.object_ref) is distinct from (p_type,p_object) then raise exception 'Payment event conflict' using errcode='42501';end if;
 return case when e.finished_at is null then 'retry' else 'duplicate' end;
end;$$;
create function mt_private.hoc_pay_finish_event(p_account text,p_event text,p_outcome text) returns void language plpgsql security definer set search_path='' as $$
begin
 perform mt_private.hoc_pay_require_on();
 update mt_private.hoc_pay_events set finished_at=now(),outcome=p_outcome where account_ref=p_account and event_ref=p_event and finished_at is null;
end;$$;
create function mt_private.hoc_pay_find(p_account text,p_intent text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a mt_private.hoc_pay_attempts;
begin
 perform mt_private.hoc_pay_require_on();
 select * into a from mt_private.hoc_pay_attempts where account_ref=p_account and intent_ref=p_intent;
 return case when a.id is null then null else mt_private.hoc_pay_attempt_json(a) end;
end;$$;

-- The only automated path into the payment gate. All values come from a provider record
-- the server just retrieved; each must equal what was stored before the customer paid.
create function mt_private.hoc_pay_receipt(p_attempt uuid,p_account text,p_intent text,p_charge text,p_total_cents integer,p_fee_cents integer,p_reversed boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare a mt_private.hoc_pay_attempts;d public.mi_tierra_deliveries;food integer;q mt_private.hoc_pay_quotes;payable boolean;
begin
 perform mt_private.hoc_pay_require_on();
 select * into a from mt_private.hoc_pay_attempts where id=p_attempt;
 if not found then raise exception 'Payment does not match' using errcode='42501';end if;
 select * into d from public.mi_tierra_deliveries where order_id=a.order_id for update;
 select * into strict a from mt_private.hoc_pay_attempts where id=p_attempt for update;
 if a.intent_ref is null or (a.account_ref,a.intent_ref,a.total_cents,a.fee_cents+a.tip_cents) is distinct from (p_account,p_intent,p_total_cents,p_fee_cents)
  or p_charge is null or (a.charge_ref is not null and a.charge_ref<>p_charge) or a.state not in ('intent_ready','succeeded') then raise exception 'Payment does not match' using errcode='42501';end if;
 if a.state='succeeded' then return mt_private.hoc_pay_attempt_json(a)||jsonb_build_object('confirmed',d.payment_attempt_id is not distinct from a.id);end if;
 select * into strict q from mt_private.hoc_pay_quotes where order_id=a.order_id;
 select subtotal_cents into food from public.mi_tierra_orders where id=a.order_id;
 payable:=d.order_id is not null and p_reversed is false and not a.cancel_requested and d.status in ('new','accepted','ready') and d.payment_status in ('awaiting','link_sent')
  and (food,d.driver_fee_cents,d.hoc_fee_cents) is not distinct from (q.food_cents,q.driver_fee_cents,q.hoc_fee_cents);
 -- The customer really paid, so always record it. If the order can no longer use the
 -- payment, hold it for refund and leave the delivery gate closed.
 update mt_private.hoc_pay_attempts set state='succeeded',charge_ref=p_charge,hold=case when payable then null else 'refund_due' end where id=p_attempt returning * into a;
 perform mt_private.hoc_pay_post('fee:'||a.id,a.merchant_id,a.order_id,'fee_collected',jsonb_build_object('processor_balance',a.fee_cents+a.tip_cents,'deferred_delivery',-a.fee_cents,'deferred_tip',-a.tip_cents));
 if payable then
  insert into mt_private.hoc_payment_receipts(merchant_id,provider,reference_hash,order_id) values(a.merchant_id,'stripe',encode(sha256(convert_to(lower(p_intent),'UTF8')),'hex'),a.order_id);
  update public.mi_tierra_deliveries set payment_status='confirmed',payment_provider='stripe',payment_reference=p_intent,payment_total_cents=a.total_cents,payment_delivery_cents=a.fee_cents,
   payment_confirmed_at=now(),payment_attempt_id=a.id,events=events||jsonb_build_array(jsonb_build_object('event','payment_confirmed','at',now(),'source','processor','attempt',d.attempt)) where order_id=a.order_id;
 end if;
 return mt_private.hoc_pay_attempt_json(a)||jsonb_build_object('confirmed',payable);
end;$$;

-- Cumulative refund and dispute state from a freshly retrieved provider record.
create function mt_private.hoc_pay_sync(p_attempt uuid,p_account text,p_intent text,p_observed_at timestamptz,p_refunded_cents integer,p_fee_refunded_cents integer,p_dispute text,p_tip_refunded_cents integer default 0) returns jsonb language plpgsql security definer set search_path='' as $$
declare a mt_private.hoc_pay_attempts;delta integer;tip_delta integer;delivered boolean;h text;
begin
 perform mt_private.hoc_pay_require_on();
 select * into a from mt_private.hoc_pay_attempts where id=p_attempt and account_ref=p_account and intent_ref=p_intent for update;
 if not found or a.state<>'succeeded' or p_observed_at is null or p_observed_at>now()+interval '5 minutes' or p_refunded_cents is null or p_fee_refunded_cents is null or p_tip_refunded_cents is null or p_dispute is null then raise exception 'Payment does not match' using errcode='42501';end if;
 if a.observed_at is not null and p_observed_at<=a.observed_at then return mt_private.hoc_pay_attempt_json(a);end if;
 delta:=p_fee_refunded_cents-a.fee_refunded_cents;tip_delta:=p_tip_refunded_cents-a.tip_refunded_cents;
 -- A refund total that falls means a refund failed and the customer is still owed.
 h:=case when p_dispute in ('open','lost') then 'dispute' when p_refunded_cents=a.total_cents then 'refunded' when a.hold='refund_due' or p_refunded_cents<a.refunded_cents then 'refund_due'
  when (p_refunded_cents,p_dispute) is distinct from (a.refunded_cents,a.dispute) and p_dispute='won' then 'dispute'
  when p_refunded_cents<>a.refunded_cents then 'partial_refund'
  else a.hold end;
 if delta<>0 or tip_delta<>0 then
  delivered:=exists(select 1 from mt_private.hoc_pay_journals where source_key='delivered:'||a.order_id);
  perform mt_private.hoc_pay_post('fee-refund:'||a.id||':'||extract(epoch from p_observed_at),a.merchant_id,a.order_id,'fee_refund',
   jsonb_build_object('processor_balance',-delta-tip_delta,case when delivered then 'fee_refund_cost' else 'deferred_delivery' end,delta,case when delivered then 'tip_refund_cost' else 'deferred_tip' end,tip_delta));
 end if;
 update mt_private.hoc_pay_attempts set observed_at=p_observed_at,refunded_cents=p_refunded_cents,fee_refunded_cents=p_fee_refunded_cents,tip_refunded_cents=p_tip_refunded_cents,dispute=p_dispute,hold=h where id=p_attempt returning * into a;
 return mt_private.hoc_pay_attempt_json(a);
end;$$;
-- Merchant staff may continue an order after a partial refund or a dispute they won.
create function mt_private.hoc_pay_release_hold(p_order uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a mt_private.hoc_pay_attempts;
begin
 perform mt_private.hoc_pay_require_on();
 select * into a from mt_private.hoc_pay_attempts where order_id=p_order and state='succeeded' for update;
 if not found or not mt_private.hoc_staff_for(a.merchant_id) then raise exception 'Payment hold unavailable' using errcode='42501';end if;
 if not (a.hold='partial_refund' or (a.hold='dispute' and a.dispute='won')) or a.refunded_cents=a.total_cents then raise exception 'Payment hold cannot be released';end if;
 update mt_private.hoc_pay_attempts set hold=null where id=a.id;
 return jsonb_build_object('hold',null);
end;$$;

-- A hold stops food leaving. It does not strand a driver who already has the order.
create function mt_private.hoc_pay_delivery_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status is distinct from old.status then
  -- Assigned back to ready means the item stayed at or returned to the counter.
  if new.status in ('ready','assigned','picked_up') and not (old.status='assigned' and new.status='ready') and exists(select 1 from mt_private.hoc_pay_attempts where order_id=new.order_id and state='succeeded' and hold is not null) then raise exception 'Payment is on hold' using errcode='42501';end if;
  if new.status='cancelled' then
   update mt_private.hoc_pay_attempts set cancel_requested=true where order_id=new.order_id and state in ('created','provider_pending','intent_ready','review') and not cancel_requested;
   update mt_private.hoc_pay_attempts set hold='refund_due' where order_id=new.order_id and state='succeeded' and hold is distinct from 'refunded' and hold is distinct from 'dispute';
  end if;
 end if;
 return new;
end;$$;
create trigger hoc_pay_delivery_guard before update of status on public.mi_tierra_deliveries for each row execute function mt_private.hoc_pay_delivery_guard();

-- Exactly one of: fee already collected by the processor, or a weekly receivable.
create function mt_private.hoc_pay_delivered() returns trigger language plpgsql security definer set search_path='' as $$
declare d public.mi_tierra_deliveries;a mt_private.hoc_pay_attempts;fee integer:=new.driver_cents+new.hoc_cents;
begin
 if not mt_private.hoc_pay_on() then return new;end if;
 select * into d from public.mi_tierra_deliveries where order_id=new.order_id;
 if d.payment_attempt_id is not null then
  select * into strict a from mt_private.hoc_pay_attempts where id=d.payment_attempt_id for update;
  if fee<>a.fee_cents then raise exception 'Delivery fee does not match payment';end if;
  perform mt_private.hoc_pay_post('delivered:'||new.order_id,new.merchant_id,new.order_id,'delivered_automatic',
   jsonb_build_object('deferred_delivery',fee-a.fee_refunded_cents,'fee_refund_cost',a.fee_refunded_cents,'driver_payable',-new.driver_cents,'hoc_fee_revenue',-new.hoc_cents,
    -- The driver is owed the tip the customer left standing when the order was handed over.
    'deferred_tip',a.tip_cents-a.tip_refunded_cents,'driver_tip_payable',a.tip_refunded_cents-a.tip_cents));
 elsif d.payment_status='confirmed' then
  perform mt_private.hoc_pay_post('delivered:'||new.order_id,new.merchant_id,new.order_id,'delivered_weekly',
   jsonb_build_object('merchant_receivable',fee,'driver_payable',-new.driver_cents,'hoc_fee_revenue',-new.hoc_cents));
 end if;
 return new;
end;$$;
create trigger hoc_pay_delivered after insert on mt_private.driver_earnings for each row execute function mt_private.hoc_pay_delivered();

create function mt_private.hoc_pay_settle(p_merchant text,p_cents integer,p_reference text) returns jsonb language plpgsql security definer set search_path='' as $$
declare due integer;k text:='settle:'||p_merchant||':'||p_reference;prior integer;
begin
 perform mt_private.hoc_pay_require_on();
 if not mt_private.hoc_is_network_operator() then raise exception 'Settlement unavailable' using errcode='42501';end if;
 if p_cents is null or p_cents<=0 or p_reference is null or p_reference !~ '^[A-Za-z0-9][A-Za-z0-9 ._:#-]{0,79}$' then raise exception 'Invalid settlement';end if;
 perform pg_advisory_xact_lock(hashtext('hoc-settle:'||p_merchant));
 select e.cents into prior from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id and e.account='settlement_cash' where j.source_key=k;
 select coalesce(sum(e.cents),0) into due from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id where j.merchant_id=p_merchant and e.account='merchant_receivable';
 if prior is not null then
  if prior<>p_cents then raise exception 'Settlement reference already used';end if;
 else
  if p_cents>due then raise exception 'Settlement is more than the balance due';end if;
  perform mt_private.hoc_pay_post(k,p_merchant,null,'weekly_settlement',jsonb_build_object('settlement_cash',p_cents,'merchant_receivable',-p_cents));due:=due-p_cents;
 end if;
 return jsonb_build_object('merchant',p_merchant,'due_cents',due);
end;$$;
create function mt_private.hoc_pay_balances() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform mt_private.hoc_pay_require_on();
 if not mt_private.hoc_is_network_operator() then raise exception 'Balances unavailable' using errcode='42501';end if;
 return coalesce((select jsonb_object_agg(merchant_id,accounts) from (select merchant_id,jsonb_object_agg(account,cents) accounts from
  (select j.merchant_id,e.account,sum(e.cents) cents from mt_private.hoc_pay_entries e join mt_private.hoc_pay_journals j on j.id=e.journal_id group by 1,2) x group by 1) y),'{}'::jsonb);
end;$$;
-- Customers see a card label, never a provider reference.
create function mt_private.hoc_pay_my_cards() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform mt_private.hoc_pay_require_on();
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'brand',brand,'last4',last4,'exp_month',exp_month,'exp_year',exp_year,'usable',mt_private.hoc_pay_consent_usable(user_id,id)) order by activated_at) from mt_private.hoc_pay_consents where user_id=auth.uid() and status='active'),'[]'::jsonb);
end;$$;

-- Customer owned profile and delivery addresses. Each function acts only on auth.uid().
create table mt_private.hoc_pay_profiles(
 user_id uuid primary key references auth.users(id) on delete cascade,
 name text not null check(name=btrim(name) and char_length(name) between 2 and 80),
 phone text not null check(phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
 updated_at timestamptz not null default now()
);
create table mt_private.hoc_pay_addresses(
 id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 label text not null check(label=btrim(label) and char_length(label) between 1 and 40),
 address text not null check(address=btrim(address) and char_length(address) between 6 and 120),
 city text not null check(city=btrim(city) and char_length(city) between 2 and 60),
 state text not null default 'IN' check(state='IN'),
 zip text not null check(zip ~ '^[0-9]{5}$'),
 notes text check(char_length(notes)<=160),
 created_at timestamptz not null default now()
);
create index hoc_pay_addresses_user on mt_private.hoc_pay_addresses(user_id);
create function mt_private.hoc_pay_is_customer() returns boolean language sql stable security definer set search_path='' as $$
 select mt_private.hoc_pay_on() and exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null);
$$;
create function mt_private.hoc_pay_require_customer() returns uuid language plpgsql stable security definer set search_path='' as $$
begin if not mt_private.hoc_pay_is_customer() then raise exception 'Sign in required' using errcode='42501';end if;return auth.uid();end;$$;
create function mt_private.hoc_pay_my_profile() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=mt_private.hoc_pay_require_customer();
begin
 return jsonb_build_object('name',(select name from mt_private.hoc_pay_profiles where user_id=u),'phone',(select phone from mt_private.hoc_pay_profiles where user_id=u),
  'addresses',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',label,'address',address,'city',city,'state',state,'zip',zip,'notes',notes) order by created_at,id) from mt_private.hoc_pay_addresses where user_id=u),'[]'::jsonb),
  'terms',(select jsonb_build_object('version',version,'body',body) from mt_private.hoc_pay_terms where is_current));
end;$$;
create function mt_private.hoc_pay_save_profile(p_name text,p_phone text) returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=mt_private.hoc_pay_require_customer();
begin
 insert into mt_private.hoc_pay_profiles(user_id,name,phone) values(u,btrim(p_name),p_phone) on conflict(user_id) do update set name=excluded.name,phone=excluded.phone,updated_at=now();
 return true;
end;$$;
create function mt_private.hoc_pay_save_address(p_id uuid,p_label text,p_address text,p_city text,p_zip text,p_notes text default null) returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=mt_private.hoc_pay_require_customer();
begin
 perform pg_advisory_xact_lock(hashtext('hoc-address:'||u));
 update mt_private.hoc_pay_addresses set label=btrim(p_label),address=btrim(p_address),city=btrim(p_city),zip=p_zip,notes=nullif(btrim(p_notes),'') where id=p_id and user_id=u;
 if not found then
  if exists(select 1 from mt_private.hoc_pay_addresses where id=p_id) then raise exception 'Address unavailable' using errcode='42501';end if;
  if (select count(*) from mt_private.hoc_pay_addresses where user_id=u)>=10 then raise exception 'Remove an address first';end if;
  insert into mt_private.hoc_pay_addresses(id,user_id,label,address,city,zip,notes) values(p_id,u,btrim(p_label),btrim(p_address),btrim(p_city),p_zip,nullif(btrim(p_notes),''));
 end if;
 return true;
end;$$;
create function mt_private.hoc_pay_remove_address(p_id uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=mt_private.hoc_pay_require_customer();
begin delete from mt_private.hoc_pay_addresses where id=p_id and user_id=u;return found;end;$$;
-- Merchants with a connected sandbox account and a pickup address.
create function mt_private.hoc_pay_shops() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform mt_private.hoc_pay_require_customer();
 return coalesce((select jsonb_agg(jsonb_build_object('merchant',m.slug,'name',m.name) order by m.name) from mt_private.hoc_merchants m join mt_private.hoc_pay_accounts b on b.merchant_id=m.slug and b.revoked_at is null where m.pickup_address is not null and m.intake_enabled),'[]'::jsonb);
end;$$;
-- Both ends of the drive, from records only, plus a limit on how often one customer can ask.
create function mt_private.hoc_pay_route(p_user uuid,p_merchant text,p_address uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare origin text;a mt_private.hoc_pay_addresses;
begin
 perform mt_private.hoc_pay_require_on();
 if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null) then raise exception 'Verified customer required' using errcode='42501';end if;
 select m.pickup_address into origin from mt_private.hoc_merchants m join mt_private.hoc_pay_accounts b on b.merchant_id=m.slug and b.revoked_at is null where m.slug=p_merchant and m.pickup_address is not null and m.intake_enabled;
 select * into a from mt_private.hoc_pay_addresses where id=p_address and user_id=p_user;
 if origin is null or a.id is null then raise exception 'Merchant or address unavailable' using errcode='42501';end if;
 if (select count(*) from mt_private.hoc_pay_delivery_quotes where user_id=p_user and created_at>now()-interval '1 hour')>=20 then raise exception 'Too many price checks';end if;
 return jsonb_build_object('pickup_address',origin,'address',a.address,'city',a.city,'state',a.state,'zip',a.zip);
end;$$;
create function mt_private.hoc_pay_delivery_quote_json(q mt_private.hoc_pay_delivery_quotes) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('quote_id',q.id,'merchant',(select name from mt_private.hoc_merchants where slug=q.merchant_id),'items',q.items,'food_cents',q.subtotal_cents,'tax_cents',q.tax_cents,'driver_fee_cents',q.driver_fee_cents,'hoc_fee_cents',q.hoc_fee_cents,
  'total_cents',q.subtotal_cents+q.tax_cents+q.driver_fee_cents+q.hoc_fee_cents,'distance_meters',q.distance_meters,'price_version',q.price_version,'expires_at',q.expires_at);
$$;
-- The caller is the server: distance from the route service, items and tax from the merchant.
create function mt_private.hoc_pay_price(p_user uuid,p_quote uuid,p_merchant text,p_address uuid,p_pickup_address text,p_cart text,p_items jsonb,p_subtotal_cents integer,p_tax_cents integer,p_meters integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb;q mt_private.hoc_pay_delivery_quotes;
begin
 r:=mt_private.hoc_pay_route(p_user,p_merchant,p_address);
 if r->>'pickup_address' is distinct from p_pickup_address then raise exception 'Pickup address changed';end if;
 if p_meters is null or p_meters<0 or p_meters>16093 then raise exception 'Outside the delivery area';end if;
 if p_meters>12070 and not (select scheduled_enabled from mt_private.hoc_pay_gate) then raise exception 'Scheduled delivery is closed';end if;
 insert into mt_private.hoc_pay_delivery_quotes(id,user_id,merchant_id,cart_ref,items,subtotal_cents,tax_cents,pickup_address,address,city,state,zip,notes,distance_meters,tier,driver_fee_cents)
 select p_quote,p_user,p_merchant,p_cart,p_items,p_subtotal_cents,p_tax_cents,p_pickup_address,a.address,a.city,a.state,a.zip,a.notes,p_meters,case when p_meters<=12070 then 'on_demand' else 'scheduled' end,mt_private.hoc_driver_fee_v2(p_meters)
 from mt_private.hoc_pay_addresses a where a.id=p_address and a.user_id=p_user returning * into strict q;
 return mt_private.hoc_pay_delivery_quote_json(q);
end;$$;
-- Order, delivery and payment quote are written together, once per price snapshot. The total is
-- the one on the customer's screen. A problem the customer can fix is returned, not raised.
create function mt_private.hoc_pay_checkout(p_user uuid,p_quote uuid,p_tip_cents integer,p_total_cents integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare s mt_private.hoc_pay_delivery_quotes;q mt_private.hoc_pay_quotes;p mt_private.hoc_pay_profiles;o uuid;
begin
 perform mt_private.hoc_pay_require_on();
 if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null) then raise exception 'Verified customer required' using errcode='42501';end if;
 if p_tip_cents is null or p_tip_cents not between 0 and 20000 then raise exception 'Invalid tip';end if;
 perform pg_advisory_xact_lock(hashtext('hoc-checkout:'||p_user));
 select * into s from mt_private.hoc_pay_delivery_quotes where id=p_quote and user_id=p_user;
 if not found then raise exception 'Price unavailable' using errcode='42501';end if;
 select * into q from mt_private.hoc_pay_quotes where delivery_quote_id=p_quote;
 if found then
  if (q.tip_cents,q.total_cents) is distinct from (p_tip_cents,p_total_cents) then return jsonb_build_object('problem','ordered');end if;
  return jsonb_build_object('order_id',q.order_id,'total_cents',q.total_cents);
 end if;
 if s.subtotal_cents+s.tax_cents+s.driver_fee_cents+s.hoc_fee_cents+p_tip_cents is distinct from p_total_cents then return jsonb_build_object('problem','changed');end if;
 if s.expires_at<=now() then return jsonb_build_object('problem','expired');end if;
 if s.tier<>'on_demand' and not (select scheduled_enabled from mt_private.hoc_pay_gate) then raise exception 'Scheduled delivery is closed';end if;
 perform 1 from mt_private.hoc_merchants m join mt_private.hoc_pay_accounts b on b.merchant_id=m.slug and b.revoked_at is null where m.slug=s.merchant_id and m.pickup_address=s.pickup_address and m.intake_enabled for share;
 if not found then return jsonb_build_object('problem','expired');end if;
 select * into p from mt_private.hoc_pay_profiles where user_id=p_user;
 if not found then return jsonb_build_object('problem','profile');end if;
 if (select count(*) from mt_private.hoc_pay_quotes x join public.mi_tierra_deliveries d on d.order_id=x.order_id where x.user_id=p_user and x.delivery_quote_id is not null and d.status='new' and d.payment_status='awaiting')>=3 then return jsonb_build_object('problem','unpaid');end if;
 insert into public.mi_tierra_orders(request_id,merchant_id,customer_name,customer_phone,pickup_time,order_items,subtotal_cents)
 values(p_quote,s.merchant_id,p.name,p.phone,now(),s.items,s.subtotal_cents) returning id into o;
 insert into public.mi_tierra_deliveries(order_id,address,city,state,zip,notes,distance_meters,driver_fee_cents,hoc_fee_cents,price_version,events)
 values(o,s.address,s.city,s.state,s.zip,s.notes,s.distance_meters,s.driver_fee_cents,s.hoc_fee_cents,s.price_version,jsonb_build_array(jsonb_build_object('event','new','at',now(),'attempt',0)));
 insert into mt_private.hoc_pay_quotes(order_id,user_id,merchant_id,food_cents,tax_cents,driver_fee_cents,hoc_fee_cents,tip_cents,delivery_quote_id)
 values(o,p_user,s.merchant_id,s.subtotal_cents,s.tax_cents,s.driver_fee_cents,s.hoc_fee_cents,p_tip_cents,s.id) returning * into q;
 return jsonb_build_object('order_id',o,'total_cents',q.total_cents);
end;$$;
-- What the customer reviews before paying. Provider references are left out.
create function mt_private.hoc_pay_my_orders() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=mt_private.hoc_pay_require_customer();
begin
 return coalesce((select jsonb_agg(jsonb_build_object('order_id',q.order_id,'order_number',o.order_number,'merchant',m.name,'food_cents',q.food_cents,'tax_cents',q.tax_cents,'driver_fee_cents',q.driver_fee_cents,'hoc_fee_cents',q.hoc_fee_cents,'tip_cents',q.tip_cents,'total_cents',q.total_cents,
   'delivery_status',d.status,'payment_status',d.payment_status,'attempt_id',a.id,'attempt_state',a.state,'hold',a.hold,'refunded_cents',coalesce(a.refunded_cents,0)) order by q.created_at desc)
  from mt_private.hoc_pay_quotes q join mt_private.hoc_merchants m on m.slug=q.merchant_id join public.mi_tierra_orders o on o.id=q.order_id join public.mi_tierra_deliveries d on d.order_id=q.order_id
  left join mt_private.hoc_pay_attempts a on a.order_id=q.order_id and a.state<>'canceled' where q.user_id=u),'[]'::jsonb);
end;$$;
create function mt_private.hoc_pay_current(p_user uuid,p_order uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a mt_private.hoc_pay_attempts;
begin
 perform mt_private.hoc_pay_require_on();
 select * into a from mt_private.hoc_pay_attempts where user_id=p_user and order_id=p_order and state<>'canceled';
 return case when a.id is null then null else mt_private.hoc_pay_attempt_json(a) end;
end;$$;

do $$
declare t text;f record;
begin
 foreach t in array array['hoc_pay_delivery_quotes','hoc_pay_profiles','hoc_pay_addresses','hoc_pay_gate','hoc_pay_accounts','hoc_pay_customers','hoc_pay_terms','hoc_pay_consents','hoc_pay_quotes','hoc_pay_attempts','hoc_pay_events','hoc_pay_journals','hoc_pay_entries'] loop
  execute format('alter table mt_private.%I enable row level security',t);
  execute format('revoke all on mt_private.%I from public,anon,authenticated,service_role',t);
 end loop;
 for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='mt_private' and p.proname like 'hoc\_pay\_%' loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f.sig);
 end loop;
end;$$;

-- Thin public wrappers: server functions for service_role, the rest for signed in people.
create function public.hoc_pay_bind_merchant(p_actor uuid,p_merchant text,p_platform text,p_account text) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_bind_merchant(p_actor,p_merchant,p_platform,p_account)$$;
create function public.hoc_pay_unbind_account(p_account text) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_unbind_account(p_account)$$;
create function public.hoc_pay_customer(p_user uuid,p_customer text default null) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_customer(p_user,p_customer)$$;
create function public.hoc_pay_start_consent(p_user uuid,p_consent uuid,p_terms text) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_start_consent(p_user,p_consent,p_terms)$$;
create function public.hoc_pay_consent(p_user uuid,p_consent uuid) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_consent(p_user,p_consent)$$;
create function public.hoc_pay_attach_setup(p_user uuid,p_consent uuid,p_setup text) returns void language sql security invoker set search_path='' as $$select mt_private.hoc_pay_attach_setup(p_user,p_consent,p_setup)$$;
create function public.hoc_pay_activate_consent(p_user uuid,p_consent uuid,p_setup text,p_customer text,p_method text,p_brand text,p_last4 text,p_exp_month integer,p_exp_year integer) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_activate_consent(p_user,p_consent,p_setup,p_customer,p_method,p_brand,p_last4,p_exp_month,p_exp_year)$$;
create function public.hoc_pay_revoke_consent(p_user uuid,p_consent uuid) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_revoke_consent(p_user,p_consent)$$;
create function public.hoc_pay_quote(p_user uuid,p_order uuid,p_tax_cents integer) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_quote(p_user,p_order,p_tax_cents)$$;
create function public.hoc_pay_claim(p_user uuid,p_order uuid,p_consent uuid) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_claim(p_user,p_order,p_consent)$$;
create function public.hoc_pay_begin(p_user uuid,p_attempt uuid) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_begin(p_user,p_attempt)$$;
create function public.hoc_pay_attach(p_attempt uuid,p_account text,p_clone text,p_intent text default null) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_attach(p_attempt,p_account,p_clone,p_intent)$$;
create function public.hoc_pay_request_cancel(p_user uuid,p_attempt uuid) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_request_cancel(p_user,p_attempt)$$;
create function public.hoc_pay_canceled(p_attempt uuid,p_account text,p_intent text) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_canceled(p_attempt,p_account,p_intent)$$;
create function public.hoc_pay_resolve_absent(p_attempt uuid,p_account text) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_resolve_absent(p_attempt,p_account)$$;
create function public.hoc_pay_receive_event(p_account text,p_event text,p_type text,p_object text,p_hash text) returns text language sql security invoker set search_path='' as $$select mt_private.hoc_pay_receive_event(p_account,p_event,p_type,p_object,p_hash)$$;
create function public.hoc_pay_finish_event(p_account text,p_event text,p_outcome text) returns void language sql security invoker set search_path='' as $$select mt_private.hoc_pay_finish_event(p_account,p_event,p_outcome)$$;
create function public.hoc_pay_find(p_account text,p_intent text) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_find(p_account,p_intent)$$;
create function public.hoc_pay_receipt(p_attempt uuid,p_account text,p_intent text,p_charge text,p_total_cents integer,p_fee_cents integer,p_reversed boolean default false) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_receipt(p_attempt,p_account,p_intent,p_charge,p_total_cents,p_fee_cents,p_reversed)$$;
create function public.hoc_pay_sync(p_attempt uuid,p_account text,p_intent text,p_observed_at timestamptz,p_refunded_cents integer,p_fee_refunded_cents integer,p_dispute text,p_tip_refunded_cents integer default 0) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_sync(p_attempt,p_account,p_intent,p_observed_at,p_refunded_cents,p_fee_refunded_cents,p_dispute,p_tip_refunded_cents)$$;
create function public.hoc_pay_release_hold(p_order uuid) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_release_hold(p_order)$$;
create function public.hoc_pay_settle(p_merchant text,p_cents integer,p_reference text) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_settle(p_merchant,p_cents,p_reference)$$;
create function public.hoc_pay_balances() returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_balances()$$;
create function public.hoc_pay_current(p_user uuid,p_order uuid) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_current(p_user,p_order)$$;
create function public.hoc_pay_shops() returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_shops()$$;
create function public.hoc_pay_route(p_user uuid,p_merchant text,p_address uuid) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_route(p_user,p_merchant,p_address)$$;
create function public.hoc_pay_price(p_user uuid,p_quote uuid,p_merchant text,p_address uuid,p_pickup_address text,p_cart text,p_items jsonb,p_subtotal_cents integer,p_tax_cents integer,p_meters integer) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_price(p_user,p_quote,p_merchant,p_address,p_pickup_address,p_cart,p_items,p_subtotal_cents,p_tax_cents,p_meters)$$;
create function public.hoc_pay_checkout(p_user uuid,p_quote uuid,p_tip_cents integer,p_total_cents integer) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_checkout(p_user,p_quote,p_tip_cents,p_total_cents)$$;
create function public.hoc_pay_is_customer() returns boolean language sql security invoker set search_path='' as $$select mt_private.hoc_pay_is_customer()$$;
create function public.hoc_pay_my_profile() returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_my_profile()$$;
create function public.hoc_pay_my_orders() returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_my_orders()$$;
create function public.hoc_pay_save_profile(p_name text,p_phone text) returns boolean language sql security invoker set search_path='' as $$select mt_private.hoc_pay_save_profile(p_name,p_phone)$$;
create function public.hoc_pay_save_address(p_id uuid,p_label text,p_address text,p_city text,p_zip text,p_notes text default null) returns boolean language sql security invoker set search_path='' as $$select mt_private.hoc_pay_save_address(p_id,p_label,p_address,p_city,p_zip,p_notes)$$;
create function public.hoc_pay_remove_address(p_id uuid) returns boolean language sql security invoker set search_path='' as $$select mt_private.hoc_pay_remove_address(p_id)$$;
create function public.hoc_pay_my_cards() returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_pay_my_cards()$$;
do $$
declare f record;signed_in text[]:=array['hoc_pay_release_hold','hoc_pay_settle','hoc_pay_balances','hoc_pay_my_cards','hoc_pay_shops','hoc_pay_is_customer','hoc_pay_my_profile','hoc_pay_my_orders','hoc_pay_save_profile','hoc_pay_save_address','hoc_pay_remove_address'];r text;
begin
 for f in select p.oid::regprocedure sig,p.proname,n.nspname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where p.proname in (select x.proname from pg_proc x join pg_namespace y on y.oid=x.pronamespace where y.nspname='public' and x.proname like 'hoc\_pay\_%') and n.nspname in ('public','mt_private') loop
  r:=case when f.proname=any(signed_in) then 'authenticated' else 'service_role' end;
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f.sig);
  execute format('grant execute on function %s to %I',f.sig,r);
 end loop;
end;$$;
commit;
