-- Lets the HOC operator see what one shop owes and record money that shop has already paid, by check,
-- cash or transfer. Apply after test-money.sql.
-- It charges nobody, moves no money and does not use HOC Pay, so it works while HOC Pay is off and it
-- does not open HOC Pay. The older hoc_pay_settle and hoc_pay_balances keep their own locks.
-- Only real completed deliveries make a debt. Test money is never here.
begin;
create table mt_private.hoc_shop_payments(
 id uuid primary key,
 merchant_id text not null references mt_private.hoc_merchants(slug),
 cents integer not null check(cents>0),
 reference text not null check(reference ~ '^[A-Za-z0-9][A-Za-z0-9 ._:#-]{0,79}$' and reference !~ '[0-9]([ -]?[0-9]){11,}'),
 received_on date not null,
 recorded_by uuid not null,
 recorded_at timestamptz not null default now(),
 voided_by uuid,
 voided_at timestamptz,
 check((voided_at is null)=(voided_by is null))
);
alter table mt_private.hoc_shop_payments enable row level security;
revoke all on mt_private.hoc_shop_payments from public,anon,authenticated,service_role;
-- One live entry for each reference at each shop. A voided one can be entered again correctly.
create unique index hoc_shop_payment_reference on mt_private.hoc_shop_payments(merchant_id,lower(reference)) where voided_at is null;
create function mt_private.hoc_shop_payment_fixed() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' or old.voided_at is not null or new.voided_at is null or (to_jsonb(new)-'voided_at'-'voided_by') is distinct from (to_jsonb(old)-'voided_at'-'voided_by') then raise exception 'Shop payments are permanent. Void the entry instead.' using errcode='42501';end if;
 return new;
end;$$;
create trigger hoc_shop_payment_fixed before update or delete on mt_private.hoc_shop_payments for each row execute function mt_private.hoc_shop_payment_fixed();
-- The same money cannot be recorded once here and once through hoc_pay_settle.
create function mt_private.hoc_shop_payment_once() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not new.test and new.source_key like 'settle:%' and exists(select 1 from mt_private.hoc_shop_payments p where p.merchant_id=new.merchant_id and p.voided_at is null and lower('settle:'||p.merchant_id||':'||p.reference)=lower(new.source_key)) then
  raise exception 'Settlement reference already used';end if;
 return new;
end;$$;
-- Named to run after hoc_money_class, which decides test or real.
create trigger hoc_shop_payment_once before insert on mt_private.hoc_pay_journals for each row execute function mt_private.hoc_shop_payment_once();

create function mt_private.hoc_shop_owes(p_merchant text) returns integer language sql stable security definer set search_path='' as $$
 select coalesce(sum(e.cents),0)::integer from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id and e.account='merchant_receivable' where j.merchant_id=p_merchant and not j.test;
$$;
create function mt_private.hoc_shop_payment_record(p_id uuid,p_merchant text,p_cents integer,p_reference text,p_received date) returns jsonb language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;ref text:=trim(p_reference);old mt_private.hoc_shop_payments;
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501';end if;
 if p_id is null or not exists(select 1 from mt_private.hoc_merchants where slug=p_merchant) or p_cents is null or p_cents<=0 or p_received is null or p_received>today or p_received<today-366
  or ref is null or ref !~ '^[A-Za-z0-9][A-Za-z0-9 ._:#-]{0,79}$' or ref ~ '[0-9]([ -]?[0-9]){11,}' then raise exception 'Check the date, amount and reference. Never use a card or bank account number.';end if;
 perform pg_advisory_xact_lock(hashtext('hoc-settle:'||p_merchant));
 -- The same entry sent again changes nothing.
 select * into old from mt_private.hoc_shop_payments where id=p_id;
 if found then
  if (old.merchant_id,old.cents,old.reference,old.received_on)<>(p_merchant,p_cents,ref,p_received) or old.voided_at is not null then raise exception 'This entry was already used';end if;
  return jsonb_build_object('merchant',p_merchant,'owes_now_cents',mt_private.hoc_shop_owes(p_merchant));
 end if;
 if exists(select 1 from mt_private.hoc_shop_payments where merchant_id=p_merchant and lower(reference)=lower(ref) and voided_at is null)
  or exists(select 1 from mt_private.hoc_pay_journals where not test and lower(source_key)=lower('settle:'||p_merchant||':'||ref)) then raise exception 'That reference is already recorded for this shop';end if;
 if p_cents>mt_private.hoc_shop_owes(p_merchant) then raise exception 'That is more than this shop owes';end if;
 insert into mt_private.hoc_shop_payments(id,merchant_id,cents,reference,received_on,recorded_by) values(p_id,p_merchant,p_cents,ref,p_received,auth.uid());
 if not mt_private.hoc_pay_post('shop-payment:'||p_id,p_merchant,null,'weekly_settlement',jsonb_build_object('settlement_cash',p_cents,'merchant_receivable',-p_cents),false) then raise exception 'This entry was already used';end if;
 return jsonb_build_object('merchant',p_merchant,'owes_now_cents',mt_private.hoc_shop_owes(p_merchant));
end;$$;
-- A mistake is undone by an opposite entry. Both stay in the ledger.
create function mt_private.hoc_shop_payment_void(p_id uuid,p_merchant text) returns jsonb language plpgsql security definer set search_path='' as $$
declare p mt_private.hoc_shop_payments;
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtext('hoc-settle:'||p_merchant));
 select * into p from mt_private.hoc_shop_payments where id=p_id and merchant_id=p_merchant for update;
 if not found then raise exception 'Payment not found for this shop';end if;
 if p.voided_at is null then
  update mt_private.hoc_shop_payments set voided_at=now(),voided_by=auth.uid() where id=p_id;
  perform mt_private.hoc_pay_post('shop-payment-void:'||p_id,p_merchant,null,'weekly_settlement',jsonb_build_object('settlement_cash',-p.cents,'merchant_receivable',p.cents),false);
 end if;
 return jsonb_build_object('merchant',p_merchant,'owes_now_cents',mt_private.hoc_shop_owes(p_merchant));
end;$$;
-- One shop's account: the total owed for finished work, less what it paid, with the lines behind it.
-- Weeks start on Monday, like the weekly scorecard. No customer name, phone or address.
create function mt_private.hoc_shop_account(p_merchant text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.hoc_is_network_operator() then raise exception 'Network operator only' using errcode='42501';end if;
 if not exists(select 1 from mt_private.hoc_merchants where slug=p_merchant) then raise exception 'Choose a shop';end if;
 return (with lines as materialized (
  select j.order_id,coalesce(max(d.day),(max(j.created_at) at time zone 'America/Indiana/Indianapolis')::date) as day,coalesce(sum(e.cents) filter(where e.account='merchant_receivable'),0) owed,
   coalesce(-sum(e.cents) filter(where e.account='driver_payable'),0) driver_fee,coalesce(-sum(e.cents) filter(where e.account='driver_tip_payable'),0) tip,coalesce(-sum(e.cents) filter(where e.account='hoc_fee_revenue'),0) hoc_fee
  from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id left join mt_private.driver_earnings d on d.order_id=j.order_id
  where j.merchant_id=p_merchant and not j.test and j.kind='delivered_weekly' group by j.id,j.order_id
 ), paid as materialized (
  select p.id,p.received_on,p.cents,p.reference,p.recorded_at,p.voided_at is not null voided,true can_void from mt_private.hoc_shop_payments p where p.merchant_id=p_merchant
  union all select j.id,(j.created_at at time zone 'America/Indiana/Indianapolis')::date,e.cents,substr(j.source_key,length('settle:'||p_merchant||':')+1),j.created_at,false,false
   from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id and e.account='settlement_cash' where j.merchant_id=p_merchant and not j.test and j.source_key like 'settle:%'
 ) select jsonb_build_object('merchant',p_merchant,'name',(select name from mt_private.hoc_merchants where slug=p_merchant),
  'delivered_cents',(select coalesce(sum(owed),0) from lines),'paid_cents',(select coalesce(sum(cents),0) from paid where not voided),'owes_now_cents',mt_private.hoc_shop_owes(p_merchant),
  'not_in_ledger',(select count(*) from mt_private.driver_earnings d where d.merchant_id=p_merchant and not d.test and mt_private.hoc_delivery_ledger(d.order_id) is null),
  'weeks',coalesce((select jsonb_agg(to_jsonb(x) order by x.week desc) from (select date_trunc('week',day)::date week,count(*) deliveries,sum(owed) owed_cents from lines group by 1) x),'[]'::jsonb),
  'deliveries',coalesce((select jsonb_agg(jsonb_build_object('order_id',l.order_id,'order_number',o.order_number,'shop_reference',o.external_ref,'day',l.day,'driver_fee_cents',l.driver_fee,'tip_cents',l.tip,'hoc_fee_cents',l.hoc_fee,'owed_cents',l.owed) order by l.day desc,l.order_id)
   from lines l left join public.mi_tierra_orders o on o.id=l.order_id where l.day>today-35),'[]'::jsonb),
  'payments',coalesce((select jsonb_agg(to_jsonb(paid) order by received_on desc,recorded_at desc) from paid),'[]'::jsonb)));
end;$$;
create function public.hoc_shop_account(p_merchant text) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_shop_account(p_merchant)$$;
create function public.hoc_shop_payment_record(p_id uuid,p_merchant text,p_cents integer,p_reference text,p_received date) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_shop_payment_record(p_id,p_merchant,p_cents,p_reference,p_received)$$;
create function public.hoc_shop_payment_void(p_id uuid,p_merchant text) returns jsonb language sql security invoker set search_path='' as $$select mt_private.hoc_shop_payment_void(p_id,p_merchant)$$;
do $$
declare f record;
begin
 for f in select p.oid::regprocedure sig,p.proname in ('hoc_shop_account','hoc_shop_payment_record','hoc_shop_payment_void') open from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','mt_private') and p.proname like 'hoc\_shop\_%' loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f.sig);
  if f.open then execute format('grant execute on function %s to authenticated',f.sig);end if;
 end loop;
end;$$;
commit;
