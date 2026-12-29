#!/usr/bin/env bash
# Disposable database only, called by run.sh. Commits its rows on purpose so that
# separate sessions really compete for the same order and event.
set -euo pipefail
Q=("$@" -v ON_ERROR_STOP=1 -qAt)
"${Q[@]}" >/dev/null <<'SQL'
update mt_private.hoc_pay_gate set sandbox_enabled=true;
insert into auth.users values('00000000-0000-4000-8000-0000000000a1','race@example.test',now());
set role service_role;
select public.hoc_pay_bind_merchant('00000000-0000-4000-8000-000000000001','mi-tierra','acct_platform1','acct_racetest1');
select public.hoc_pay_customer('00000000-0000-4000-8000-0000000000a1','cus_race0001');
select public.hoc_pay_start_consent('00000000-0000-4000-8000-0000000000a1','60000000-0000-4000-8000-000000000001','sandbox-1');
select public.hoc_pay_attach_setup('00000000-0000-4000-8000-0000000000a1','60000000-0000-4000-8000-000000000001','seti_race0001');
select public.hoc_pay_activate_consent('00000000-0000-4000-8000-0000000000a1','60000000-0000-4000-8000-000000000001','seti_race0001','cus_race0001','pm_race0001','visa','4242',12,2099);
select public.mt_place_delivery('{"request_id":"60000000-0000-4000-8000-000000000002","customer_name":"Sample guest","customer_phone":"+18125550190","subtotal_cents":3000,"order_items":[{"id":"test","name":"Sample food","qty":1}]}'::jsonb||jsonb_build_object('pickup_time',now()),'{"address":"12 Fictional Street","city":"Columbus","state":"IN","zip":"47201","distance_meters":6035,"driver_fee_cents":750,"hoc_fee_cents":100}');
select public.hoc_pay_quote('00000000-0000-4000-8000-0000000000a1',(select id from public.mi_tierra_orders where request_id='60000000-0000-4000-8000-000000000002'),0);
SQL
ORDER=$("${Q[@]}" <<< "select id from public.mi_tierra_orders where request_id='60000000-0000-4000-8000-000000000002'")
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
race(){ local sql=$1 i pids=(); for i in 1 2 3 4 5 6 7 8; do "${Q[@]}" <<< "set role service_role;$sql" >"$T/$i" & pids+=($!); done; for i in "${pids[@]}"; do wait "$i"; done; cat "$T"/[1-8]; }
want(){ if [ "$1" = "$2" ]; then echo "PASS race: $3"; else echo "FAIL race: $3 (got $1, want $2)"; exit 1; fi; }
IDS=$(race "select public.hoc_pay_claim('00000000-0000-4000-8000-0000000000a1','$ORDER','60000000-0000-4000-8000-000000000001')->>'attempt_id'")
want "$(wc -l <<< "$IDS")" 8 'eight parallel checkouts all answered'
want "$(sort -u <<< "$IDS" | wc -l)" 1 'eight parallel checkouts share one attempt'
AT=$(head -1 <<< "$IDS")
want "$(race "select public.hoc_pay_begin('00000000-0000-4000-8000-0000000000a1','$AT')->>'started_at'" | sort -u | wc -l)" 1 'parallel starts share one start time'
"${Q[@]}" <<< "set role service_role;select public.hoc_pay_attach('$AT','acct_racetest1','pm_raceclone1','pi_race0001')" >/dev/null
want "$(race "select public.hoc_pay_receive_event('acct_racetest1','evt_race0001','payment_intent.succeeded','pi_race0001',repeat('a',64))" | grep -c '^new$')" 1 'one of eight parallel deliveries of an event is new'
want "$(race "select public.hoc_pay_receipt('$AT','acct_racetest1','pi_race0001','ch_race0001',3850,850)->>'confirmed'" | sort | uniq -c | tr -s ' ')" ' 8 true' 'parallel receipts agree'
want "$("${Q[@]}" <<< "select (select count(*) from mt_private.hoc_payment_receipts where order_id='$ORDER')||'/'||(select count(*) from mt_private.hoc_pay_journals where order_id='$ORDER')||'/'||(select count(*) from public.mi_tierra_deliveries d,lateral jsonb_array_elements(d.events) e where d.order_id='$ORDER' and e->>'event'='payment_confirmed')")" 1/1/1 'one receipt, one fee, one confirmation'
U=00000000-0000-4000-8000-0000000000a1; P=60000000-0000-4000-8000-000000000009
"${Q[@]}" >/dev/null <<< "update mt_private.hoc_merchants set intake_enabled=true where slug='mi-tierra';insert into mt_private.hoc_pay_profiles(user_id,name,phone) values('$U','Sample Guest','+18125550191');insert into mt_private.hoc_pay_addresses(id,user_id,label,address,city,zip) values('$P','$U','Home','12 Fictional Street','Columbus','47201');
set role service_role;select public.hoc_pay_price('$U','$P','mi-tierra','$P',public.hoc_pay_route('$U','mi-tierra','$P')->>'pickup_address','sample-small','[{\"id\":\"sample\",\"name\":\"Sample item\",\"qty\":1}]',3000,210,7644);"
want "$(race "select public.hoc_pay_checkout('$U','$P',500,4860)->>'order_id'" | sort | uniq -c | awk '{print $1}')" 8 'eight parallel order buttons place one order'
"${Q[@]}" <<< "update mt_private.hoc_pay_gate set sandbox_enabled=false"
