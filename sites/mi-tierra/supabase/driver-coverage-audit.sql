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
 kind text not null check(kind in ('presence_snapshot','presence_available','presence_unavailable','presence_observation','presence_removed','delivery_claimed','claim_released','custody_transition','available_driving_started','available_driving_ended','service_driving_started','service_driving_ended','arrived_at_pickup','access_removed')),
 source text not null check(source in ('database_observation','driver_attestation')),
 presence_available boolean, heartbeat_at timestamptz, background_until timestamptz,
 delivery_state text check(delivery_state in ('new','accepted','ready','assigned','picked_up','failed','handed_off','returned','cancelled')),
 request_token uuid unique,
 reason text check(reason ~ '^[a-z_]{1,40}$'),
 check((order_id is null)=(attempt is null)),check(attempt is null or attempt>=0),
 check((source='driver_attestation')=(request_token is not null))
);
create index hoc_coverage_driver_time on mt_private.hoc_driver_coverage_events(driver_id,recorded_at,event_id);
-- A correction never changes a row above. It says what the driver or an operator states should
-- have been recorded, when, and why. Codes only, so no names or notes end up here.
create table mt_private.hoc_driver_coverage_corrections(
 correction_id bigint generated always as identity primary key,
 recorded_at timestamptz not null default clock_timestamp(),
 driver_id uuid not null, actor_id uuid not null, actor_role text not null check(actor_role in ('driver','operator')),
 corrects_event_id bigint references mt_private.hoc_driver_coverage_events(event_id),
 kind text not null check(kind in ('available_driving_started','available_driving_ended','service_driving_started','service_driving_ended','arrived_at_pickup','recorded_in_error')),
 stated_at timestamptz not null, order_id uuid, attempt integer,
 reason text not null check(reason in ('forgot','offline','wrong_entry','access_removed','order_recovered')),
 request_token uuid not null unique,
 check((order_id is null)=(attempt is null)),check((kind='recorded_in_error')<=(corrects_event_id is not null))
);
create index hoc_coverage_correction_driver on mt_private.hoc_driver_coverage_corrections(driver_id,recorded_at);
create table mt_private.hoc_coverage_export_log(
 export_id bigint generated always as identity primary key, recorded_at timestamptz not null default clock_timestamp(),
 operator_id uuid not null, driver_id uuid not null, incident_at timestamptz not null, case_ref text not null check(case_ref~'^[A-Za-z0-9_-]{3,64}$')
);
alter table mt_private.hoc_coverage_audit_meta enable row level security;
alter table mt_private.hoc_driver_coverage_events enable row level security;
alter table mt_private.hoc_coverage_export_log enable row level security;
alter table mt_private.hoc_driver_coverage_corrections enable row level security;
revoke all on mt_private.hoc_coverage_audit_meta,mt_private.hoc_driver_coverage_events,mt_private.hoc_coverage_export_log,mt_private.hoc_driver_coverage_corrections from public,anon,authenticated,service_role;
-- Rows intentionally do not reference customer order or Auth user records: ordinary purge/deletion must not erase historical evidence.
create function mt_private.hoc_coverage_no_mutation() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Coverage evidence is append-only';end;$$;
revoke all on function mt_private.hoc_coverage_no_mutation() from public,anon,authenticated,service_role;
create trigger hoc_coverage_events_no_mutation before update or delete or truncate on mt_private.hoc_driver_coverage_events for each statement execute function mt_private.hoc_coverage_no_mutation();
create trigger hoc_coverage_corrections_no_mutation before update or delete or truncate on mt_private.hoc_driver_coverage_corrections for each statement execute function mt_private.hoc_coverage_no_mutation();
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

-- Losing access is evidence too: the driver can no longer state an end after it.
create function mt_private.hoc_coverage_access_observation() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and lower(new.email)=lower(old.email) then return null;end if;
 insert into mt_private.hoc_driver_coverage_events(driver_id,actor_id,kind,source) select u.id,auth.uid(),'access_removed','database_observation' from auth.users u where lower(u.email)=lower(old.email);
 return null;
end;$$;
revoke all on function mt_private.hoc_coverage_access_observation() from public,anon,authenticated,service_role;
create trigger hoc_coverage_access after update or delete on mt_private.driver_invited for each row execute function mt_private.hoc_coverage_access_observation();

create function mt_private.hoc_coverage_delivery_observation() returns trigger language plpgsql security definer set search_path='' as $$
declare subject uuid;why text;
begin
 -- Only a reason written by this same change, for example an operator recovery.
 if new.events is distinct from old.events then why:=substring(new.events->-1->>'reason' from '^[a-z_]{1,40}$');end if;
 if new.assigned_driver_id is distinct from old.assigned_driver_id then
  if old.assigned_driver_id is not null then
   insert into mt_private.hoc_driver_coverage_events(driver_id,actor_id,order_id,attempt,kind,source,delivery_state,reason) values(old.assigned_driver_id,auth.uid(),old.order_id,old.attempt,'claim_released','database_observation',new.status,why);
  end if;
  if new.assigned_driver_id is not null and new.driver_accepted_attempt=new.attempt then
   insert into mt_private.hoc_driver_coverage_events(driver_id,actor_id,order_id,attempt,kind,source,delivery_state) values(new.assigned_driver_id,auth.uid(),new.order_id,new.attempt,'delivery_claimed','database_observation',new.status);
  end if;
 end if;
 if new.status is distinct from old.status then
  -- A new offer belongs to nobody yet, so it is never written against the previous driver.
  subject:=case when new.status='assigned' then new.assigned_driver_id else coalesce(new.assigned_driver_id,old.assigned_driver_id) end;
  if subject is not null then
   insert into mt_private.hoc_driver_coverage_events(driver_id,actor_id,order_id,attempt,kind,source,delivery_state,reason) values(subject,auth.uid(),new.order_id,case when new.assigned_driver_id is null then old.attempt else new.attempt end,'custody_transition','database_observation',new.status,why);
  end if;
 end if;
 return new;
end;$$;
revoke all on function mt_private.hoc_coverage_delivery_observation() from public,anon,authenticated,service_role;
create trigger hoc_coverage_delivery after update on public.mi_tierra_deliveries for each row execute function mt_private.hoc_coverage_delivery_observation();

-- The user attests a milestone from the parked vehicle; UI must never require interaction while driving.
-- A service start covers one trip, which can hold several orders. It names the order it began
-- with. Arrivals are per order.
-- Server receipts, not arbitrary client timestamps. Offline gaps require separate reviewed correction evidence.
create function public.hoc_driver_attest_coverage(p_kind text,p_token uuid,p_order uuid default null,p_attempt integer default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare subject uuid:=auth.uid(); e mt_private.hoc_driver_coverage_events; d public.mi_tierra_deliveries; last_av text;last_sv text;trip mt_private.hoc_driver_coverage_events;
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
 select * into trip from mt_private.hoc_driver_coverage_events where driver_id=subject and kind in ('service_driving_started','service_driving_ended') order by recorded_at desc,event_id desc limit 1;
 last_sv:=trip.kind;
 if p_kind in ('service_driving_started','arrived_at_pickup') then
  if p_order is null or p_attempt is null then raise exception 'Current claimed attempt required';end if;
  select * into d from public.mi_tierra_deliveries where order_id=p_order and assigned_driver_id=subject for update;
  if not found or d.attempt is distinct from p_attempt or d.driver_accepted_attempt is distinct from p_attempt or d.status<>'assigned' then raise exception 'Current claimed attempt required';end if;
  if p_kind='service_driving_started' and (last_sv='service_driving_started' or last_av='available_driving_started') then raise exception 'Previous coverage attestation still open';end if;
  if p_kind='arrived_at_pickup' and last_sv is distinct from 'service_driving_started' then raise exception 'Attest service driving start first';end if;
  -- The order this trip began with was taken back. That trip has to end before a new arrival.
  if p_kind='arrived_at_pickup' and exists(select 1 from mt_private.hoc_driver_coverage_events where driver_id=subject and order_id=trip.order_id and attempt=trip.attempt and kind='claim_released' and event_id>trip.event_id) then raise exception 'End the earlier trip first';end if;
  if p_kind='arrived_at_pickup' and exists(select 1 from mt_private.hoc_driver_coverage_events where driver_id=subject and order_id=p_order and attempt=p_attempt and kind='arrived_at_pickup') then raise exception 'Arrival already recorded';end if;
 else
  if p_order is not null or p_attempt is not null then raise exception 'Driver-level attestation cannot specify an order';end if;
  if p_kind='available_driving_started' and (not mt_private.hoc_my_driver_available() or last_av='available_driving_started' or last_sv='service_driving_started' or exists(select 1 from public.mi_tierra_deliveries where assigned_driver_id=subject and status in ('picked_up','failed'))) then raise exception 'Availability attestation unavailable';end if;
  if p_kind='available_driving_ended' and last_av is distinct from 'available_driving_started' then raise exception 'No open availability attestation';end if;
  if p_kind='service_driving_ended' and (last_sv is distinct from 'service_driving_started' or exists(select 1 from public.mi_tierra_deliveries where assigned_driver_id=subject and (status in ('picked_up','failed') or (status='assigned' and order_id=trip.order_id and attempt=trip.attempt)))) then raise exception 'Open service or custody remains or no service began';end if;
 end if;
 insert into mt_private.hoc_driver_coverage_events(driver_id,actor_id,order_id,attempt,kind,source,request_token) values(subject,subject,p_order,p_attempt,p_kind,'driver_attestation',p_token);
 return true;
end;$$;
revoke all on function public.hoc_driver_attest_coverage(text,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.hoc_driver_attest_coverage(text,uuid,uuid,integer) to authenticated;

-- A driver corrects only their own record. An operator can do it for a driver, which is the only
-- way once access is removed. The stated time is a statement, kept apart from the receipt time.
create function public.hoc_correct_driver_coverage(p_driver uuid,p_kind text,p_stated_at timestamptz,p_reason text,p_token uuid,p_event bigint default null,p_order uuid default null,p_attempt integer default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();role text;c mt_private.hoc_driver_coverage_corrections;
begin
 role:=case when p_driver=actor and mt_private.mt_is_driver() then 'driver' when mt_private.hoc_is_network_operator() then 'operator' end;
 if actor is null or role is null then raise exception 'Own record or network operator only' using errcode='42501';end if;
 if p_kind is null or p_token is null or p_reason is null or p_stated_at is null or not isfinite(p_stated_at) or p_stated_at>clock_timestamp() or p_stated_at<(select capture_started_at from mt_private.hoc_coverage_audit_meta where singleton) then raise exception 'Valid correction required';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_token::text||':coverage-correction',0));
 select * into c from mt_private.hoc_driver_coverage_corrections where request_token=p_token;
 if found then
  if (c.driver_id,c.actor_id,c.kind,c.stated_at,c.reason,c.corrects_event_id,c.order_id,c.attempt) is not distinct from (p_driver,actor,p_kind,p_stated_at,p_reason,p_event,p_order,p_attempt) then return true;end if;
  raise exception 'Correction token conflict';
 end if;
 if p_event is not null and not exists(select 1 from mt_private.hoc_driver_coverage_events e where e.event_id=p_event and e.driver_id=p_driver and e.source='driver_attestation') then raise exception 'Only this driver''s own statements can be corrected';end if;
 if p_kind in ('service_driving_started','arrived_at_pickup') and p_order is null then raise exception 'Name the order';end if;
 if p_order is not null and (p_kind not in ('service_driving_started','arrived_at_pickup') or not exists(select 1 from mt_private.hoc_driver_coverage_events e where e.driver_id=p_driver and e.order_id=p_order and e.attempt=p_attempt and e.kind='delivery_claimed')) then raise exception 'This driver never claimed that order';end if;
 insert into mt_private.hoc_driver_coverage_corrections(driver_id,actor_id,actor_role,corrects_event_id,kind,stated_at,order_id,attempt,reason,request_token) values(p_driver,actor,role,p_event,p_kind,p_stated_at,p_order,p_attempt,p_reason,p_token);
 return true;
end;$$;
revoke all on function public.hoc_correct_driver_coverage(uuid,text,timestamptz,text,uuid,bigint,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.hoc_correct_driver_coverage(uuid,text,timestamptz,text,uuid,bigint,uuid,integer) to authenticated;

-- Export raw observations and attestations, not inferred insurance coverage. Only the network operator can retrieve an incident window.
create function public.hoc_coverage_incident_evidence(p_driver uuid,p_incident timestamptz,p_case_ref text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare w_start timestamptz;w_end timestamptz;capture_start timestamptz;asof timestamptz:=clock_timestamp();payload jsonb;fixes jsonb;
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
 select coalesce(jsonb_agg(to_jsonb(c)-'request_token' order by c.recorded_at,c.correction_id),'[]'::jsonb) into fixes from mt_private.hoc_driver_coverage_corrections c where c.driver_id=p_driver and (c.stated_at between w_start and w_end or c.recorded_at between w_start and w_end);
 insert into mt_private.hoc_coverage_export_log(operator_id,driver_id,incident_at,case_ref) values(auth.uid(),p_driver,p_incident,p_case_ref);
 return jsonb_build_object('kind','raw_evidence_not_coverage_determination','driver_id',p_driver,'incident_at',p_incident,'window_start',w_start,'window_end',w_end,'capture_started_at',capture_start,'exported_at',asof,'window_precedes_capture',w_start<capture_start,'window_not_elapsed',w_end>asof,'events',payload,'corrections',fixes);
end;$$;
revoke all on function public.hoc_coverage_incident_evidence(uuid,timestamptz,text) from public,anon,authenticated,service_role;
grant execute on function public.hoc_coverage_incident_evidence(uuid,timestamptz,text) to authenticated;
commit;
