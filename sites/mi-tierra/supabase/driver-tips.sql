-- Shows drivers the tip next to the delivery fee. Apply after hoc-pay.sql. Read only: it moves
-- no money and changes no record. driver_cents stays the delivery fee alone, because the
-- ledger and the operator reports depend on that. The three functions below are the versions
-- from multi-driver.sql with tip_cents added and nothing else changed.
begin;
-- Before handoff: the paid tip the customer has left standing. No paid HOC Pay order means zero.
create function mt_private.hoc_driver_tip_left(p_order uuid) returns integer language sql stable security definer set search_path='' as $$
 select coalesce((select a.tip_cents-a.tip_refunded_cents from public.mi_tierra_deliveries d join mt_private.hoc_pay_attempts a on a.id=d.payment_attempt_id where d.order_id=p_order and a.state='succeeded'),0);
$$;
-- After handoff: exactly what the ledger owes the driver. A later refund does not reduce it.
create function mt_private.hoc_driver_tip_owed(p_order uuid) returns integer language sql stable security definer set search_path='' as $$
 select coalesce((select -sum(e.cents) from mt_private.hoc_pay_journals j join mt_private.hoc_pay_entries e on e.journal_id=j.id where j.source_key='delivered:'||p_order and e.account='driver_tip_payable'),0)::integer;
$$;
revoke all on function mt_private.hoc_driver_tip_left(uuid),mt_private.hoc_driver_tip_owed(uuid) from public,anon,authenticated,service_role;

create or replace function mt_private.mt_driver_jobs() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'merchant_id',m.slug,'merchant_name',m.name,'pickup_address',d.pickup_address,'order_number',o.order_number,'customer_name',case when d.assigned_driver_id=auth.uid() then o.customer_name else null end,'customer_phone',case when d.assigned_driver_id=auth.uid() then o.customer_phone else null end,'pickup_time',o.pickup_time,'order_items',case when d.assigned_driver_id=auth.uid() then o.order_items else '[]'::jsonb end,'subtotal_cents',case when d.assigned_driver_id=auth.uid() then o.subtotal_cents else null end,'delivery',jsonb_build_object('address',case when d.assigned_driver_id=auth.uid() then d.address else null end,'city',case when d.assigned_driver_id=auth.uid() then d.city else null end,'state',case when d.assigned_driver_id=auth.uid() then d.state else null end,'zip',case when d.assigned_driver_id=auth.uid() then d.zip else null end,'notes',case when d.assigned_driver_id=auth.uid() then d.notes else null end,'distance_meters',d.distance_meters,'driver_fee_cents',d.driver_fee_cents,'tip_cents',mt_private.hoc_driver_tip_left(d.order_id),'status',d.status,'attempt',d.attempt,'driver_accepted',coalesce(d.assigned_driver_id=auth.uid() and d.driver_accepted_attempt=d.attempt,false))) order by o.pickup_time) from public.mi_tierra_deliveries d join public.mi_tierra_orders o on o.id=d.order_id join mt_private.hoc_merchants m on m.slug=o.merchant_id where d.attempt>0 and ((d.assigned_driver_id=auth.uid() and d.status in ('assigned','picked_up','failed')) or (d.assigned_driver_id is null and d.status='assigned' and mt_private.hoc_my_driver_available()))),'[]'::jsonb);
end;$$;

create or replace function mt_private.mt_driver_operations(p_day date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_day is null or p_day>today or p_day<today-90 then raise exception 'Invalid report date';end if;
 return jsonb_build_object(
 'available',mt_private.hoc_my_driver_available(),
 'batch',coalesce((select jsonb_agg(x.id order by x.pos) from mt_private.driver_batch b cross join lateral unnest(b.order_ids) with ordinality x(id,pos) join public.mi_tierra_deliveries d on d.order_id=x.id and d.status in ('assigned','picked_up') and d.driver_accepted_attempt=d.attempt and d.assigned_driver_id=auth.uid() where b.driver_id=auth.uid()),'[]'::jsonb),
 'earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0),'tip_cents',coalesce(sum(mt_private.hoc_driver_tip_owed(order_id)),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day=p_day),
 'mileage',coalesce((select jsonb_agg(jsonb_build_object('id',id,'source','odometer','start_tenths',start_tenths,'end_tenths',end_tenths) order by start_tenths) from mt_private.driver_mileage where driver_id=auth.uid() and day=p_day and voided_at is null),'[]'::jsonb)||coalesce((select jsonb_agg(jsonb_build_object('id',id,'source','gps','start_tenths',0,'end_tenths',miles_tenths) order by created_at) from mt_private.driver_gps_runs where driver_id=auth.uid() and day=p_day and voided_at is null),'[]'::jsonb));
end;$$;

create or replace function mt_private.mt_driver_pnl(p_start date,p_end date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Indiana/Indianapolis')::date;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_start is null or p_end is null or p_start>p_end or p_end>today or p_start<today-90 then raise exception 'Invalid report period';end if;
 return jsonb_build_object(
 'merchants',coalesce((select jsonb_agg(to_jsonb(x) order by x.merchant_id) from (select e.merchant_id,m.name,count(*) orders,sum(e.driver_cents) driver_cents,sum(mt_private.hoc_driver_tip_owed(e.order_id)) tip_cents from mt_private.driver_earnings e join mt_private.hoc_merchants m on m.slug=e.merchant_id where e.driver_id=auth.uid() and e.day between p_start and p_end group by e.merchant_id,m.name) x),'[]'::jsonb),
 'earnings',(select jsonb_build_object('orders',count(*),'driver_cents',coalesce(sum(driver_cents),0),'tip_cents',coalesce(sum(mt_private.hoc_driver_tip_owed(order_id)),0)) from mt_private.driver_earnings where driver_id=auth.uid() and day between p_start and p_end),
 'miles_tenths',(select coalesce(sum(end_tenths-start_tenths),0) from mt_private.driver_mileage where driver_id=auth.uid() and day between p_start and p_end and voided_at is null)+(select coalesce(sum(miles_tenths),0) from mt_private.driver_gps_runs where driver_id=auth.uid() and day between p_start and p_end and voided_at is null),
 'minutes',(select coalesce(sum(minutes),0) from mt_private.driver_hours where driver_id=auth.uid() and day between p_start and p_end),
 'expenses',coalesce((select jsonb_agg(jsonb_build_object('id',id,'day',day,'category',category,'cents',cents) order by day,created_at) from mt_private.driver_expenses where driver_id=auth.uid() and day between p_start and p_end and voided_at is null),'[]'::jsonb));
end;$$;
commit;
