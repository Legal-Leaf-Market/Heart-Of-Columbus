-- Disposable proof only: the legacy fixture represents an in-flight delivery.
-- Close it before testing the migration's zero-active-delivery requirement.
update public.mi_tierra_deliveries set status='cancelled' where order_id='10000000-0000-4000-8000-000000000001';
update public.mi_tierra_orders set status='cancelled' where id='10000000-0000-4000-8000-000000000001';
