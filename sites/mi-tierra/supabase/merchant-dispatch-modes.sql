-- DRAFT STAGING ONLY. Apply after #253 on a disposable database.
-- Legacy readers are pool-only. Until all readers/claims/notifications/payment
-- gates are replaced together, the hard checks prohibit mode change/driver grants.
begin;
create type mt_private.hoc_dispatch_mode as enum ('HOC_POOL','MERCHANT_IN_HOUSE','MERCHANT_HYBRID');
alter table mt_private.hoc_merchants
 add column dispatch_mode mt_private.hoc_dispatch_mode not null default 'HOC_POOL',
 add column overflow_delay_seconds integer not null default 240 check(overflow_delay_seconds between 180 and 300),
 add constraint hoc_dispatch_modes_release_hold check(dispatch_mode='HOC_POOL');
create table mt_private.hoc_merchant_driver_membership(
 driver_id uuid primary key references auth.users(id) on delete cascade,
 merchant_id text not null references mt_private.hoc_merchants(slug),
 active boolean not null default false,
 created_at timestamptz not null default clock_timestamp(),
 constraint hoc_merchant_driver_release_hold check(not active)
);
create index hoc_merchant_driver_scope on mt_private.hoc_merchant_driver_membership(merchant_id,driver_id);
alter table mt_private.hoc_merchant_driver_membership enable row level security;
revoke all on mt_private.hoc_merchant_driver_membership from public,anon,authenticated,service_role;
-- No RPC, no grants, no trigger on existing delivery tables, no new driver rows.
-- Do not remove release hold until scoped identities, queue reads, offer locks,
-- recovery, push, checkout and financial projections all honor the same policy.
commit;
