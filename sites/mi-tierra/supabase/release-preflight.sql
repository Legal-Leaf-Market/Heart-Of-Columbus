-- Run this against production before the release in RELEASE.md. It only reads.
-- stop: must be fixed first. missing: an earlier file is not installed. review: a person must look.
-- Works whatever is installed. Names and counts only, no customer data.
begin transaction read only;
with files(place,file,marker) as (values
 (1,'schema','public.mi_tierra_orders'),(2,'delivery','public.mi_tierra_deliveries'),(3,'driver-operations','mt_private.driver_earnings'),(4,'driver-mobile','mt_private.driver_gps_runs'),
 (5,'multi-merchant','mt_private.hoc_merchants'),(6,'network-operations','mt_private.hoc_network_costs'),(7,'universal-payments','mt_private.hoc_payment_receipts')
), release(file,marker) as (values
 ('scheduled-dispatch','mt_private.hoc_schedule_config'),('driver-coverage-audit','mt_private.hoc_driver_coverage_events'),('merchant-dispatch-modes','mt_private.hoc_merchant_driver_membership'),
 ('hoc-pay','mt_private.hoc_pay_gate'),('weekly-scorecard','mt_private.hoc_driver_codes'),('merchant-paid-proof','mt_private.hoc_paid_gate'),('shop-payments','mt_private.hoc_shop_payments')
), counts(kind,what,needs,q) as (values
 ('stop','deliveries out with a driver or waiting to be returned. Finish these first','public.mi_tierra_deliveries','select count(*) n from public.mi_tierra_deliveries where status in (''assigned'',''picked_up'',''failed'')'),
 ('review','open orders not yet with a driver. They carry on after the release','public.mi_tierra_deliveries','select count(*) n from public.mi_tierra_deliveries where status in (''new'',''accepted'',''ready'',''returned'')'),
 ('review','shops with live intake switched on. Expected zero','mt_private.hoc_merchants','select count(*) n from mt_private.hoc_merchants where intake_enabled and slug<>''mi-tierra'''),
 ('review','completed deliveries already on record. They count as real and are not billed','mt_private.driver_earnings','select count(*) n from mt_private.driver_earnings'),
 ('review','approved driver emails','mt_private.driver_invited','select count(*) n from mt_private.driver_invited'),
 ('review','network operators','mt_private.hoc_network_operators','select count(*) n from mt_private.hoc_network_operators'),
 ('review','push devices. The push functions are not in the repo, compare them by hand','mt_private.driver_push_device','select count(*) n from mt_private.driver_push_device')
), base(name,hash) as (values
 ('mt_private.hoc_delivery_origin()','4c21d06b03b0160ca40276a29f3ef476'),
 ('mt_private.hoc_driver_available()','8f5458380dc24768bd42723c43eeda43'),
 ('mt_private.hoc_external_delivery_impl(p_merchant text, p_actor uuid, p_order jsonb, p_delivery jsonb)','fbc60411efa4826868dab6c9b65f4d7e'),
 ('mt_private.hoc_external_request_impl(p_merchant text, p_actor uuid, p_order jsonb, p_delivery jsonb)','04865a5c26935e44af900cf1af8715a6'),
 ('mt_private.hoc_is_network_operator()','fe6cf0ba8b6ab3889826d19e1582cd16'),
 ('mt_private.hoc_merchant_config(p_merchant text)','622fe9c556283f9a292ef968ee1415f1'),
 ('mt_private.hoc_network_add_cost(p_id uuid, p_merchant text, p_day date, p_category text, p_cents integer)','78cfe98aa5114c8bcc4aea84582f686d'),
 ('mt_private.hoc_network_report(p_start date, p_end date)','c08950f0899281ecfe884a7a09834f50'),
 ('mt_private.hoc_network_void_cost(p_id uuid)','2a0214c6a1b51403ae00f15eb15e76c2'),
 ('mt_private.hoc_payment_action(p_id uuid, p_action text, p_provider text, p_reference text, p_total_cents integer, p_delivery_cents integer)','ddea26c4fa2251bf809452ebf58806dd'),
 ('mt_private.hoc_require_paid_delivery()','53c66b40ede2278fe86446da793dc60c'),
 ('mt_private.hoc_staff_for(p_merchant text)','9c8df1dc13682023fab120108a6f7642'),
 ('mt_private.mt_catering_status(p_id uuid, p_status text)','76f7c95758eff1b19ccc5b9e955f0b46'),
 ('mt_private.mt_delivery_action(p_id uuid, p_event text, p_attempt integer, p_reason text, p_confirm boolean)','2a75d8108687d34c25713bd75ab6d600'),
 ('mt_private.mt_delivery_order_guard()','df53542c9abd2d415a6c0e2377987bf7'),
 ('mt_private.mt_driver_ack_guard()','568633575a79df34a201ca15244c4556'),
 ('mt_private.mt_driver_add_expense(p_id uuid, p_day date, p_category text, p_cents integer)','b21f1af1aa9d2046c52854792d69f67b'),
 ('mt_private.mt_driver_dispatch_guard()','bbaa4d44daf85f1c7f1294a4f34a0d52'),
 ('mt_private.mt_driver_gps_log(p_id uuid, p_day date, p_miles integer)','b32abf4d8509ed229bdd97dbb0fd7a03'),
 ('mt_private.mt_driver_gps_void(p_id uuid)','25ce997abfdc0c9cca0f84c19f4f67b8'),
 ('mt_private.mt_driver_heartbeat()','b3a7a83a8201e023b7b5af6bf9590253'),
 ('mt_private.mt_driver_jobs()','a1f38afd3f568935db3cf332e2e43b33'),
 ('mt_private.mt_driver_log_mileage(p_id uuid, p_day date, p_start integer, p_end integer)','bcd54c00afd10b283e78e1dadfe8275d'),
 ('mt_private.mt_driver_offer(p_id uuid, p_attempt integer, p_accept boolean)','a253d9b27981564789fc7049c9091b22'),
 ('mt_private.mt_driver_operations(p_day date)','656d40ac21a95453801ea67bfd78fc73'),
 ('mt_private.mt_driver_pnl(p_start date, p_end date)','f038e201b4b57d5c34424417fa167838'),
 ('mt_private.mt_driver_presence()','0bd02598eb1f019617c1f51124c52956'),
 ('mt_private.mt_driver_save_batch(p_ids uuid[])','9722eb509e86f8f65c9b4e6600c0961d'),
 ('mt_private.mt_driver_set_available(p_available boolean)','4efc3529f47675770f821158e8284664'),
 ('mt_private.mt_driver_set_minutes(p_day date, p_minutes integer)','dabd9e79649a9e6ccaabbac56f1d1763'),
 ('mt_private.mt_driver_void_expense(p_id uuid)','c09c1a1873f1b51afbd2955199a69fe2'),
 ('mt_private.mt_driver_void_mileage(p_id uuid)','3b18ce3e54c13286bfb03e79f39f4ab1'),
 ('mt_private.mt_is_driver()','2e07111953fcd2fc6f8658da5c07eebb'),
 ('mt_private.mt_is_staff()','e9e622cc49c309895ea58ff335428720'),
 ('mt_private.mt_mileage_method_guard()','fda0faaa524ffb316914cea9b2a05b41'),
 ('mt_private.mt_update_status(p_id uuid, p_status text, p_staff_name text)','9f6a4e3cd7afda2fb58beadb53a6dca3'),
 ('public.hoc_external_delivery(p_merchant text, p_actor uuid, p_order jsonb, p_delivery jsonb)','d777f78592251b9750ad7b78c5b76baf'),
 ('public.hoc_external_request(p_merchant text, p_actor uuid, p_order jsonb, p_delivery jsonb)','3beea172915d4d81ac0b1f643a668dc1'),
 ('public.hoc_is_network_operator()','601439178764b88fe389a5b841b01aba'),
 ('public.hoc_merchant_config(p_merchant text)','b07bfd9c10af1c50524588aa8e43fc14'),
 ('public.hoc_network_add_cost(p_id uuid, p_merchant text, p_day date, p_category text, p_cents integer)','f6f0dce2ad8a6158cdad482891b54422'),
 ('public.hoc_network_report(p_start date, p_end date)','231f208c52b79634a799130d8efb3e9b'),
 ('public.hoc_network_void_cost(p_id uuid)','f69daf0bb9a87562a8ea3e82ea83ed91'),
 ('public.hoc_payment_action(p_id uuid, p_action text, p_provider text, p_reference text, p_total_cents integer, p_delivery_cents integer)','f74093b0dcf7c55f6bb84e3538d1aaad'),
 ('public.hoc_staff_for(p_merchant text)','83537c57255f78a593416a6a1a8da252'),
 ('public.mt_catering_status(p_id uuid, p_status text)','dffdcfcd8a1432deb9be689934b0b2fa'),
 ('public.mt_delivery_action(p_id uuid, p_event text, p_attempt integer, p_reason text, p_confirm boolean)','f437664a7ad0fe8ad56ec3f7a8506249'),
 ('public.mt_driver_add_expense(p_id uuid, p_day date, p_category text, p_cents integer)','2c05841572e69d5e00862b207510fd3e'),
 ('public.mt_driver_gps_log(p_id uuid, p_day date, p_miles integer)','16cecf6c778604f80cfccfd3f3edf558'),
 ('public.mt_driver_gps_void(p_id uuid)','90fb6093831d6e4793a1d3100c6349b1'),
 ('public.mt_driver_heartbeat()','c6a6a0e237b01027838ca1ca595b433d'),
 ('public.mt_driver_jobs()','6c8fe70e14c0e35dd3993e77863e92a6'),
 ('public.mt_driver_log_mileage(p_id uuid, p_day date, p_start integer, p_end integer)','2e9fdae541ca376a4348e0d79b7f5165'),
 ('public.mt_driver_offer(p_id uuid, p_attempt integer, p_accept boolean)','97adbd79d269a85cc53835fad4ffd0f3'),
 ('public.mt_driver_operations(p_day date)','b0ce1ffac45a43bd919a8dc99d6323f5'),
 ('public.mt_driver_pnl(p_start date, p_end date)','ec9515fed6f9d028c08b54baa7f91f7e'),
 ('public.mt_driver_presence()','f1ff7d8949b1d9bb8dcfa9f8b50381e5'),
 ('public.mt_driver_save_batch(p_ids uuid[])','cc7bf9c4a16f5d9014d90231c2764cd6'),
 ('public.mt_driver_set_available(p_available boolean)','00863851089232096e5cf539c8ba4488'),
 ('public.mt_driver_set_minutes(p_day date, p_minutes integer)','e8beda46690eea3c2720e13508bffc69'),
 ('public.mt_driver_void_expense(p_id uuid)','a76d68cf4a25b83ace0698298b7b36f6'),
 ('public.mt_driver_void_mileage(p_id uuid)','0a5349a1e1dd3d752a8331cdecf9b228'),
 ('public.mt_is_driver()','dbd213d2e76ef4ca47ce549eb072f451'),
 ('public.mt_is_staff()','cf675d392911dabc61ae3f3aa24ab168'),
 ('public.mt_place_delivery(p_order jsonb, p_delivery jsonb)','584b7f9504bce29f5f6ae12c275a1f9d'),
 ('public.mt_place_order(p_order jsonb)','c0ddf9592763fbd82a2a49817cb646e6'),
 ('public.mt_purge_orders()','4ae4e153e6bc8f7514eeac44581e6ed6'),
 ('public.mt_update_status(p_id uuid, p_status text, p_staff_name text)','acc7eea9a10d8600cd8c06903092b974')
), replaced(name) as (values
 ('mt_private.hoc_external_request_impl(p_merchant text, p_actor uuid, p_order jsonb, p_delivery jsonb)'),
 ('mt_private.hoc_merchant_config(p_merchant text)'),
 ('mt_private.hoc_network_add_cost(p_id uuid, p_merchant text, p_day date, p_category text, p_cents integer)'),
 ('mt_private.hoc_network_report(p_start date, p_end date)'),
 ('mt_private.mt_delivery_action(p_id uuid, p_event text, p_attempt integer, p_reason text, p_confirm boolean)'),
 ('mt_private.mt_driver_add_expense(p_id uuid, p_day date, p_category text, p_cents integer)'),
 ('mt_private.mt_driver_dispatch_guard()'),
 ('mt_private.mt_driver_gps_log(p_id uuid, p_day date, p_miles integer)'),
 ('mt_private.mt_driver_jobs()'),
 ('mt_private.mt_driver_log_mileage(p_id uuid, p_day date, p_start integer, p_end integer)'),
 ('mt_private.mt_driver_offer(p_id uuid, p_attempt integer, p_accept boolean)'),
 ('mt_private.mt_driver_operations(p_day date)'),
 ('mt_private.mt_driver_pnl(p_start date, p_end date)'),
 ('mt_private.mt_driver_save_batch(p_ids uuid[])'),
 ('mt_private.mt_driver_set_minutes(p_day date, p_minutes integer)'),
 ('public.hoc_network_add_cost(p_id uuid, p_merchant text, p_day date, p_category text, p_cents integer)'),
 ('public.mt_driver_add_expense(p_id uuid, p_day date, p_category text, p_cents integer)'),
 ('public.mt_driver_gps_log(p_id uuid, p_day date, p_miles integer)'),
 ('public.mt_driver_log_mileage(p_id uuid, p_day date, p_start integer, p_end integer)'),
 ('public.mt_driver_set_minutes(p_day date, p_minutes integer)')
), trig(name) as (values
 ('hoc_delivery_origin'),
 ('hoc_require_paid_delivery'),
 ('mt_delivery_order_guard'),
 ('mt_driver_ack_guard'),
 ('mt_driver_dispatch_guard'),
 ('mt_mileage_method_guard')
), here as (
 select n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' as name,md5(regexp_replace(p.prosrc,'\s','','g')) as hash
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','mt_private') and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
), wanted(tab,con) as (values
 ('mt_private.driver_invited','driver_invited_email_check'),('mt_private.driver_earnings','driver_earnings_driver_id_fkey'),('mt_private.driver_hours','driver_hours_pkey'),
 ('public.mi_tierra_deliveries','mi_tierra_deliveries_distance_meters_check'),('public.mi_tierra_deliveries','mi_tierra_deliveries_check'),('public.mi_tierra_deliveries','hoc_payment_confirmation_shape')
), out(kind,what,n) as (
 select 'missing','earlier file not installed: '||file||'.sql',1 from files where to_regclass(marker) is null
 union all select 'stop','part of this release is already installed: '||file||'.sql',1 from release where to_regclass(marker) is not null
 union all select 'stop','a rule the release replaces is missing: '||con,1 from wanted w where not exists(select 1 from pg_constraint c where c.conrelid=to_regclass(w.tab) and c.conname=w.con)
 union all select kind,what,(xpath('/row/n/text()',query_to_xml(q,false,true,'')))[1]::text::integer from counts where to_regclass(needs) is not null
 union all select case when h.name in (select name from replaced) then 'stop' else 'review' end,'function differs from the repo, '||case when h.name in (select name from replaced) then 'and the release would overwrite it: ' else 'the release leaves it alone: ' end||h.name,1 from here h join base b using(name) where h.hash<>b.hash
 union all select 'stop','push devices are installed without the background_until time or verified_at the release reads',1 where to_regclass('mt_private.driver_push_device') is not null and 2>(select count(*) from pg_attribute a where a.atttypid='timestamptz'::regtype and not a.attisdropped and ((a.attrelid=to_regclass('mt_private.driver_presence') and a.attname='background_until') or (a.attrelid=to_regclass('mt_private.driver_push_device') and a.attname='verified_at')))
 union all select 'review','trigger is not in the repo: '||t.tgname||' on '||n.nspname||'.'||c.relname,1 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','mt_private') and t.tgname not in (select name from trig)
 union all select 'review','the rollback will refuse, owned by another role: '||x.name,1 from (select c.oid::regclass::text name,c.relowner o,'pg_class'::regclass k,c.oid from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','mt_private') and c.relkind in ('r','p','v','m','S') union all select p.oid::regprocedure::text,p.proowner,'pg_proc'::regclass,p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','mt_private')) x where not pg_has_role(current_user,x.o,'usage') and not exists(select 1 from pg_depend d where d.classid=x.k and d.objid=x.oid and d.deptype='e')
 union all select 'review','function is not in the repo: '||h.name,1 from here h where not exists(select 1 from base b where b.name=h.name)
 union all select 'missing','function in the repo is not installed: '||b.name,1 from base b where not exists(select 1 from here h where h.name=b.name)
 union all select 'review','the rollback will refuse, '||problem,1 from (
-- <before>
with recursive
-- <located>
-- Which schema each object really lives in. Whatever is not listed here belongs to no schema, so it counts as outside.
 located(c,o,ns) as (select 'pg_class'::regclass::oid,oid,relnamespace from pg_class union all select 'pg_proc'::regclass,oid,pronamespace from pg_proc union all select 'pg_type'::regclass,oid,typnamespace from pg_type
  union all select 'pg_constraint'::regclass,oid,connamespace from pg_constraint union all select 'pg_rewrite'::regclass,w.oid,r.relnamespace from pg_rewrite w join pg_class r on r.oid=w.ev_class
  union all select 'pg_trigger'::regclass,t.oid,coalesce(f.connamespace,r.relnamespace) from pg_trigger t join pg_class r on r.oid=t.tgrelid left join pg_constraint f on t.tgisinternal and f.oid=t.tgconstraint
  union all select 'pg_policy'::regclass,p.oid,r.relnamespace from pg_policy p join pg_class r on r.oid=p.polrelid union all select 'pg_attrdef'::regclass,a.oid,r.relnamespace from pg_attrdef a join pg_class r on r.oid=a.adrelid
  union all select 'pg_statistic_ext'::regclass,oid,stxnamespace from pg_statistic_ext union all select 'pg_operator'::regclass,oid,oprnamespace from pg_operator union all select 'pg_opclass'::regclass,oid,opcnamespace from pg_opclass union all select 'pg_opfamily'::regclass,oid,opfnamespace from pg_opfamily
  union all select 'pg_amop'::regclass,x.oid,f.opfnamespace from pg_amop x join pg_opfamily f on f.oid=x.amopfamily union all select 'pg_amproc'::regclass,x.oid,f.opfnamespace from pg_amproc x join pg_opfamily f on f.oid=x.amprocfamily
  union all select 'pg_collation'::regclass,oid,collnamespace from pg_collation union all select 'pg_conversion'::regclass,oid,connamespace from pg_conversion union all select 'pg_ts_config'::regclass,oid,cfgnamespace from pg_ts_config union all select 'pg_ts_dict'::regclass,oid,dictnamespace from pg_ts_dict
  union all select 'pg_ts_parser'::regclass,oid,prsnamespace from pg_ts_parser union all select 'pg_ts_template'::regclass,oid,tmplnamespace from pg_ts_template
  union all select 'pg_default_acl'::regclass,oid,nullif(defaclnamespace,0) from pg_default_acl union all select 'pg_namespace'::regclass,oid,oid from pg_namespace),
-- </located>
 ext(c,o) as (select classid,objid from pg_depend where deptype='e'),
 -- What the restore removes itself: mt_private, and in public every table, view, sequence, type and function that no extension or event trigger owns.
 roots(c,o) as (select 'pg_namespace'::regclass::oid,oid from pg_namespace where nspname='mt_private'
  union all select 'pg_class'::regclass,oid from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p','v','m','S') and ('pg_class'::regclass::oid,oid) not in (select c,o from ext)
  union all select 'pg_type'::regclass,oid from pg_type where typnamespace='public'::regnamespace and typtype in ('d','e','r') and ('pg_type'::regclass::oid,oid) not in (select c,o from ext)
  union all select 'pg_class'::regclass,oid from pg_class where relnamespace='public'::regnamespace and relkind='c' and ('pg_type'::regclass::oid,reltype) not in (select c,o from ext)
  union all select 'pg_proc'::regclass,oid from pg_proc where pronamespace='public'::regnamespace and ('pg_proc'::regclass::oid,oid) not in (select c,o from ext) and oid not in (select evtfoid from pg_event_trigger)),
 -- Everything that goes with it, however far away: whatever depends on it, and the whole of anything a part of which goes.
 gone(c,o) as (select c,o from roots union select d.c,d.o from (select * from gone) g cross join lateral (select classid c,objid o from pg_depend where refclassid=g.c and refobjid=g.o union all select refclassid,refobjid from pg_depend where classid=g.c and objid=g.o and deptype in ('i','e')) d),
 -- What stays in public: extensions with all their parts, and functions of event triggers.
 stays(c,o) as (select c,o from ext union all select 'pg_proc'::regclass::oid,evtfoid from pg_event_trigger union select d.classid,d.objid from (select * from stays) g join pg_depend d on d.refclassid=g.c and d.refobjid=g.o and d.deptype in ('i','a')),
 blocks(why,c,o) as (
  select 'something outside our schemas depends on ours',g.c,g.o from gone g left join located l using(c,o) left join pg_namespace n on n.oid=l.ns where coalesce(n.nspname,'') not in ('public','mt_private','pg_toast')
  union all select 'the restore cannot replace this in public',l.c,l.o from located l where l.ns='public'::regnamespace and l.c not in ('pg_namespace'::regclass,'pg_default_acl'::regclass) and (l.c,l.o) not in (select c,o from gone) and (l.c,l.o) not in (select c,o from stays)
  union all select 'a snapshot leaves this out, its table is in another schema','pg_statistic_ext'::regclass,s.oid from pg_statistic_ext s join pg_class r on r.oid=s.stxrelid where s.stxnamespace::regnamespace::text in ('public','mt_private') and r.relnamespace::regnamespace::text not in ('public','mt_private'))
select distinct why||': '||pg_describe_object(c,o,0) as problem from blocks
-- An event trigger runs on every table made during the restore, and could open it. Each one must be read and named first.
union all select 'an event trigger is on and has to be reviewed: '||evtname||'='||print||', on '||evtevent||', runs '||evtfoid::regprocedure from (
 select e.*,md5(concat_ws('|',e.evtevent,e.evttags,e.evtenabled,e.evtowner::regrole,p.proowner::regrole,p.prosecdef,p.proconfig,p.prolang,p.prosrc,p.probin)) as print from pg_event_trigger e join pg_proc p on p.oid=e.evtfoid where e.evtenabled<>'D' and e.evtevent<>'login') e
 where e.evtname||'='||e.print<>all(coalesce(string_to_array(current_setting('hoc.reviewed_event_triggers',true),','),'{}'))
-- </before>
) b
 union all select 'review','the rollback will refuse, default permissions in mt_private set by another role: '||d.defaclrole::regrole,1 from pg_default_acl d where d.defaclnamespace=to_regnamespace('mt_private') and not pg_has_role(current_user,d.defaclrole,'usage')
 union all select distinct 'review','the rollback will refuse, permission given by another role: '||x.grantor::regrole||' on '||o.name,1 from (
   select c.oid::regclass::text name,c.relowner own,c.relacl acl,c.relnamespace ns from pg_class c union all select a.attrelid::regclass||'.'||a.attname,c.relowner,a.attacl,c.relnamespace from pg_attribute a join pg_class c on c.oid=a.attrelid
   union all select p.oid::regprocedure::text,p.proowner,p.proacl,p.pronamespace from pg_proc p where not exists(select 1 from pg_depend e where e.classid='pg_proc'::regclass and e.objid=p.oid and e.deptype='e')) o cross join lateral aclexplode(o.acl) x
   where o.ns in (to_regnamespace('public'),to_regnamespace('mt_private')) and x.grantor<>o.own and not pg_has_role(current_user,x.grantor,'member')
)
select kind,what,n from out order by array_position(array['stop','missing','review'],kind),what;
rollback;
