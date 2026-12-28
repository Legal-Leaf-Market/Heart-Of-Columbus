-- Synthetic rows before the migration prove backfill.
insert into public.mi_tierra_orders(id,request_id,customer_name,customer_phone,pickup_time,order_items,subtotal_cents)
values('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Sample MT','+18125550101',now(), '[{"id":"sample","name":"Sample order","qty":1}]',1200);
insert into public.mi_tierra_deliveries(order_id,address,city,state,zip,distance_meters,driver_fee_cents,hoc_fee_cents)
values('10000000-0000-4000-8000-000000000001','1 Fictional Lane','Columbus','IN','47201',6035,750,100);
insert into mt_private.driver_earnings(order_id,driver_id,day,delivered_at,driver_cents,hoc_cents)
values('10000000-0000-4000-8000-000000000099','00000000-0000-4000-8000-000000000004',(now() at time zone 'America/Indiana/Indianapolis')::date,now(),500,100);
