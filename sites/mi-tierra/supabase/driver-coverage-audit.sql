-- DRAFT: additive evidence capture after #253. No driver grants, policy or legal certification.
-- No fabricated coverage periods from claims or heartbeats. Obtain legal/broker approval before activation.
begin;
-- Avoid beginning capture midway through an active custody chain.
lock table public.mi_tierra_deliveries in access exclusive mode;
lock table mt_private.driver_presence in access exclusive mode;
do $$ begin if exists(select 1 from public.mi_tierra_deliveries where status in ('assigned','picked_up','failed')) then raise exception 'Drain active dispatch before coverage capture'; end if; end; $$;
create table mt_private.hoc_coverage_audit_meta(singleton boolean primary key check(singleton),capture_started_at timestamptz not null default clock_timestamp());
insert into mt_private.hoc_coverage_audit_meta(singleton) values(true);
create table mt_private.hoc_driver_coverage_events(
 event_id bigint generated always as identity primary key,
 recorded_at timestamptz not null default clock_timestamp(),
 driver_id uuid not null, actor_id uuid, order_id uuid, attempt integer,
 kind text not null check(kind in ('presence_snapshot','presence_available','presence_unavailable','presence_observation','presence_removed','delivery_claimed','claim_released','custody_transition','available_driving_started','available_driving_ended','service_driving_started','service_driving_ended','arrived_at_pickup')),
 source text not null check(source in ('database_observation','driver_attestation')),
 presence_available boolean, heartbeat_at timestamptz, background_until timestamptz,
 delivery_state text check(delivery_state in ('new','accepted','ready','assigned','picked_up','failed','handed_off','returned','cancelled')),
 request_token uuid unique,
 check((order_id is null)=(attempt is null)),check(attempt is null or attempt>=0),
 check((source='driver_attestation')=(request_token is not null))
);
create index hoc_coverage_driver_time on mt_private.hoc_driver_coverage_events(driver_id,recorded_at,event_id);
create table mt_private.hoc_coverage_export_log(
 export_id bigint generated always as identity primary key, recorded_at timestamptz not null default clock_timestamp(),
 operator_id uuid not null, driver_id uuid not null, incident_at timestamptz not null, case_ref text not null check(case_ref~'^[A-Za-z0-9_-]{3,64}$')
);
alter table mt_private.hoc_coverage_audit_meta enable row level security;
alter table mt_private.hoc_driver_coverage_events enable row level security;
alter table mt_private.hoc_coverage_export_log enable row level security;
revoke all on mt_private.hoc_coverage_audit_meta,mt_private.hoc_driver_coverage_events,mt_private.hoc_coverage_export_log from public,anon,authenticated,service_role;
-- Rows intentionally do not reference customer order or Auth user records: ordinary purge/deletion must not erase historical evidence.
create function mt_private.hoc_coverage_no_mutation() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Coverage evidence is append-only';end;$$;
revoke all on function mt_private.hoc_coverage_no_mutation() from public,anon,authenticated,service_role;
create trigger hoc_coverage_events_no_mutation before update or delete or truncate on mt_private.hoc_driver_coverage_events for each statement execute function mt_private.hoc_coverage_no_mutation();
create trigger hoc_coverage_export_no_mutation before update or delete or truncate on mt_private.hoc_coverage_export_log for each statement execute function mt_private.hoc_coverage_no_mutation();

create function mt_private.hoc_coverage_presence_observation() returns trigger language plpgsql security definer set search_path='' as $$
declare k text; r mt_private.driver_presence;
begin
 if tg_op='DELETE' then r:=old;k:='presence_removed';
 elsif tg_op='INSERT' then r:=new;k:=case when new.available then 'presence_available' else 'presence_unavailable' end;
 else
  if new.available is not distinct from old.available and new.heartbeat_at is not distinct from old.heartbeat_at and (to_jsonb(new)->>'background_until') is not distinct from (to_jsonb(old)->>'background_until') then return new;end if;
  r:=new;k:=case when new.available is distinct from old.available then case when new.available then 'presence_available' else 'presence_unavailable' end else 'presence_observation' end;
 end if;
 insert into mt_private.hoc_driver_coverage_events(driver_id,actor_id,kind,source,presence_available,heartbeat_at,background_until)
 values(r.driver_id,auth.uid(),k,'database_observation',case when tg_op='DELETE' then false else r.available end,r.heartbeat_at,(to_jsonb(r)->>'background_until')::timestamptz);
 if tg_op='DELETE' then return old;end if;return new;
end;$$;
revoke all on function mt_private.hoc_coverage_presence_observation() from public,anon,authenticated,service_role;
create trigger hoc_coverage_presence after insert or update or delete on mt_private.driver_presence for each row execute function mt_private.hoc_coverage_presence_observation();
-- Snapshot only; historical online/coverage start time is not inferred from the existing row.
insert into mt_private.hoc_driver_coverage_events(driver_id,kind,source,presence_available,heartbeat_at,background_until)
select p.driver_id,'presence_snapshot','database_observation',p.available,p.heartbeat_at,(to_jsonb(p)->>'background_until')::timestamptz from mt_private.driver_presence p;

create function mt_private.hoc_coverage_delivery_observation() returns trigger language plpgsql security definer set search_path='' as $$
declare subject uuid;
begin
 if new.assigned_driver_id is distinct from old.assigned_driver_id then
  if old.assigned_driver_id is not null then
   insert into mt_private.hoc_driver_coverage_events(driver_id,actor_id,order_id,attempt,kind,source,delivery_state) values(old.assigned_driver_id,auth.uid(),old.order_id,old.attempt,'claim_released','database_observation',new.status);
  end if;
  if new.assigned_driver_id is not null and new.driver_accepted_attempt=new.attempt then
   insert into mt_private.hoc_driver_coverage_events(driver_id,actor_id,order_id,attempt,kind,source,delivery_state) values(new.assigned_driver_id,auth.uid(),new.order_id,new.attempt,'delivery_claimed','database_observation',new.status);
  end if;
 end if;
 if new.status is distinct from old.status then
  subject:=coalesce(new.assigned_driver_id,old.assigned_driver_id);
  if subject is not null then
   insert into mt_private.hoc_driver_coverage_events(driver_id,actor_id,order_id,attempt,kind,source,delivery_state) values(subject,auth.uid(),new.order_id,case when new.assigned_driver_id is null then old.attempt else new.attempt end,'custody_transition','database_observation',new.status);
  end if;
 end if;
 return new;
end;$$;
revoke all on function mt_private.hoc_coverage_delivery_observation() from public,anon,authenticated,service_role;
create trigger hoc_coverage_delivery after update on public.mi_tierra_deliveries for each row execute function mt_private.hoc_coverage_delivery_observation();

-- The user attests a milestone from the parked vehicle; UI must never require interaction while driving.
-- Server receipts, not arbitrary client timestamps. Offline gaps require separate reviewed correction evidence.
create function public.hoc_driver_attest_coverage(p_kind text,p_token uuid,p_order uuid default null,p_attempt integer default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare subject uuid:=auth.uid(); e mt_private.hoc_driver_coverage_events; d public.mi_tierra_deliveries; last_av text;last_sv text;
begin
 if not mt_private.mt_is_driver() then raise exception 'Driver only' using errcode='42501';end if;
 if p_token is null or p_kind is null or p_kind not in ('available_driving_started','available_driving_ended','service_driving_started','service_driving_ended','arrived_at_pickup') then raise exception 'Invalid coverage attestation';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(subject::text||':coverage-attestation',0));
 select * into e from mt_private.hoc_driver_coverage_events where request_token=p_token;
 if found then
  if e.driver_id=subject and e.kind=p_kind and e.order_id is not distinct from p_order and e.attempt is not distinct from p_attempt then return true;end if;
  raise exception 'Attestation token conflict';
 end if;
 select kind into last_av from mt_private.hoc_driver_coverage_events where driver_id=subject and kind in ('available_driving_started','available_driving_ended') order by recorded_at desc,event_id desc limit 1;
 select kind into last_sv from mt_private.hoc_driver_coverage_events where driver_id=subject and kind in ('service_driving_started','service_driving_ended') order by recorded_at desc,event_id desc limit 1;
 if p_kind in ('service_driving_started','arrived_at_pickup') then
  if p_order is null or p_attempt is null then raise exception 'Current claimed attempt required';end if;
  select * into d from public.mi_tierra_deliveries where order_id=p_order and assigned_driver_id=subject for update;
  if not found or d.attempt is distinct from p_attempt or d.driver_accepted_attempt is distinct from p_attempt or d.status<>'assigned' then raise exception 'Current claimed attempt required';end if;
  if p_kind='service_driving_started' and (last_sv='service_driving_started' or last_av='available_driving_started') then raise exception 'Previous coverage attestation still open';end if;
  if p_kind='arrived_at_pickup' and last_sv is distinct from 'service_driving_started' then raise exception 'Attest service driving start first';end if;
  if p_kind='arrived_at_pickup' and exists(select 1 from mt_private.hoc_driver_coverage_events where driver_id=subject and order_id=p_order and attempt=p_attempt and kind='arrived_at_pickup') then raise exception 'Arrival already recorded';end if;
 else
  if p_order is not null or p_attempt is not null then raise exception 'Driver-level attestation cannot specify an order';end if;
  if p_kind='available_driving_started' and (not mt_private.hoc_my_driver_available() or last_av='available_driving_started' or last_sv='service_driving_started' or exists(select 1 from public.mi_tierra_deliveries where assigned_driver_id=subject and status in ('picked_up','failed'))) then raise exception 'Availability attestation unavailable';end if;
  if p_kind='available_driving_ended' and last_av is distinct from 'available_driving_started' then raise exception 'No open availability attestation';end if;
  if p_kind='service_driving_ended' and (last_sv is distinct from 'service_driving_started' or exists(select 1 from public.mi_tierra_deliveries where assigned_driver_id=subject and status in ('assigned','picked_up','failed'))) then raise exception 'Open service or custody remains or no service began';end if;
 end if;
 insert into mt_private.hoc_driver_coverage_events(driver_id,actor_id,order_id,attempt,kind,source,request_token) values(subject,subject,p_order,p_attempt,p_kind,'driver_attestation',p_token);
 return true;
end;$$;
revoke all on function public.hoc_driver_attest_coverage(text,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.hoc_driver_attest_coverage(text,uuid,uuid,integer) to authenticated;

-- Export raw observations and attestations, not inferred insurance coverage. Only the network operator can retrieve an incident window.
create function public.hoc_coverage_incident_evidence(p_driver uuid,p_incident timestamptz,p_case_ref text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare w_start timestamptz;w_end timestamptz;capture_start timestamptz;asof timestamptz:=clock_timestamp();payload jsonb;
begin
 if not mt_private.hoc_is_network_operator() or auth.uid() is null then raise exception 'Network operator only' using errcode='42501';end if;
 if p_driver is null or p_incident is null or not isfinite(p_incident) or p_incident>asof or p_incident<'2000-01-01'::timestamptz or p_case_ref is null or p_case_ref!~'^[A-Za-z0-9_-]{3,64}$' then raise exception 'Valid incident and non-PII case reference required';end if;
 w_start:=p_incident-interval '12 hours';w_end:=p_incident+interval '12 hours';
 select capture_started_at into strict capture_start from mt_private.hoc_coverage_audit_meta where singleton;
 -- Include the latest preceding observation of each kind, never fabricate starts or ends at window boundaries.
 with before_window as (select distinct on(kind) * from mt_private.hoc_driver_coverage_events where driver_id=p_driver and recorded_at<w_start order by kind,recorded_at desc,event_id desc),
 within_window as (select * from mt_private.hoc_driver_coverage_events where driver_id=p_driver and recorded_at>=w_start and recorded_at<=w_end),
 selected as (select * from before_window union all select * from within_window)
 select coalesce(jsonb_agg(to_jsonb(e)-'request_token' order by e.recorded_at,e.event_id),'[]'::jsonb) into payload from selected e;
 insert into mt_private.hoc_coverage_export_log(operator_id,driver_id,incident_at,case_ref) values(auth.uid(),p_driver,p_incident,p_case_ref);
 return jsonb_build_object('kind','raw_evidence_not_coverage_determination','driver_id',p_driver,'incident_at',p_incident,'window_start',w_start,'window_end',w_end,'capture_started_at',capture_start,'exported_at',asof,'window_precedes_capture',w_start<capture_start,'window_not_elapsed',w_end>asof,'events',payload);
end;$$;
revoke all on function public.hoc_coverage_incident_evidence(uuid,timestamptz,text) from public,anon,authenticated,service_role;
grant execute on function public.hoc_coverage_incident_evidence(uuid,timestamptz,text) to authenticated;
commit;
