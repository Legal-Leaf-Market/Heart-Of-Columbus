#!/usr/bin/env bash
set -euo pipefail
# Pass a psql command, e.g. tests/db/run.sh docker exec -i CONTAINER psql -U postgres -d postgres.
# Must be a fresh, disposable database. Never point this at a production project.
cd "$(dirname "$0")/../.."
"$@" -v ON_ERROR_STOP=1 < tests/db/bootstrap.sql
for f in schema catering security-hardening staff-allowlist staff-deny delivery driver-operations driver-pnl driver-mobile; do
  "$@" -v ON_ERROR_STOP=1 < "supabase/$f.sql"
done
"$@" -v ON_ERROR_STOP=1 < tests/db/legacy.sql
"$@" -v ON_ERROR_STOP=1 < supabase/multi-merchant.sql
"$@" -v ON_ERROR_STOP=1 < supabase/network-availability.sql
"$@" -v ON_ERROR_STOP=1 < tests/db/network.sql
"$@" -v ON_ERROR_STOP=1 < tests/db/network-availability.sql

"$@" -v ON_ERROR_STOP=1 < supabase/network-operations.sql
"$@" -v ON_ERROR_STOP=1 < tests/db/network-operations.sql

"$@" -v ON_ERROR_STOP=1 < tests/db/payment-preflight.sql
"$@" -v ON_ERROR_STOP=1 < supabase/universal-payments.sql
"$@" -v ON_ERROR_STOP=1 < tests/db/universal-payments.sql

# Multi-driver recovery proof (fresh disposable database; tests roll back).
"$@" -v ON_ERROR_STOP=1 < supabase/multi-driver.sql
"$@" -v ON_ERROR_STOP=1 < tests/db/multi-driver.sql

# Scheduled dispatch policy (switch stays off; tests roll back).
"$@" -v ON_ERROR_STOP=1 < supabase/scheduled-dispatch.sql
"$@" -v ON_ERROR_STOP=1 < tests/db/scheduled-dispatch.sql

# Driver coverage evidence and dormant merchant dispatch modes (tests roll back).
"$@" -v ON_ERROR_STOP=1 < supabase/driver-coverage-audit.sql
"$@" -v ON_ERROR_STOP=1 < tests/db/driver-coverage-audit.sql
"$@" -v ON_ERROR_STOP=1 < supabase/merchant-dispatch-modes.sql
"$@" -v ON_ERROR_STOP=1 < tests/db/merchant-dispatch-staging.sql

# HOC Pay. Its later proofs leave committed orders, so it stays last.
"$@" -v ON_ERROR_STOP=1 < supabase/hoc-pricing.sql
"$@" -v ON_ERROR_STOP=1 < supabase/hoc-pay.sql
"$@" -v ON_ERROR_STOP=1 < tests/db/hoc-pay.sql
# Read only weekly numbers. Proved below against the committed pilot orders.
"$@" -v ON_ERROR_STOP=1 < supabase/weekly-scorecard.sql
# Tips on the driver page. Proved below against the committed pilot orders.
"$@" -v ON_ERROR_STOP=1 < supabase/driver-tips.sql
# Price rule v2 for one merchant tablet at a time. Every merchant stays on v1 (tests roll back).
"$@" -v ON_ERROR_STOP=1 < supabase/merchant-price-v2.sql
"$@" -v ON_ERROR_STOP=1 < tests/db/merchant-price-v2.sql
# Signed payment proof for one merchant tablet at a time. Off for every merchant.
"$@" -v ON_ERROR_STOP=1 < supabase/merchant-paid-proof.sql
# Test money apart from real money. First on copies that already hold both kinds, then here.
node tests/db/test-money.mjs "$@"
"$@" -v ON_ERROR_STOP=1 < supabase/test-money.sql
# The operator sees and records what each shop has paid. Works with HOC Pay off.
"$@" -v ON_ERROR_STOP=1 < supabase/shop-payments.sql
# Real parallel sessions, which a single transaction proof cannot show.
bash tests/db/hoc-pay-race.sh "$@"
# The real payment flow against these real functions, with a simulated provider.
node tests/db/hoc-pay-flow.mjs "$@"
# Five merchants, three drivers and the whole paid order, across every lane.
node tests/db/pilot-integration.mjs "$@"
# One merchant paid through its own Shopify: signed notices in, exact ledger out. HOC Pay is off.
node tests/db/merchant-paid.mjs "$@"
# A shop that confirms payments itself: what it owes and what it paid. HOC Pay is off.
node tests/db/shop-payments.mjs "$@"
# The database release in RELEASE.md, from what main has today, with its checks and its rollback.
node tests/db/release-rehearsal.mjs "$@"
# The rollback against broad default permissions, on a small synthetic database.
node tests/db/release-grants.mjs "$@"
