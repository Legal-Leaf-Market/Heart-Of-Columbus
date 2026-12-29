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

"$@" -v ON_ERROR_STOP=1 < supabase/hoc-pricing.sql
"$@" -v ON_ERROR_STOP=1 < supabase/hoc-pay.sql
"$@" -v ON_ERROR_STOP=1 < tests/db/hoc-pay.sql
# Real parallel sessions, which a single transaction proof cannot show.
bash tests/db/hoc-pay-race.sh "$@"
# The real payment flow against these real functions, with a simulated provider.
node tests/db/hoc-pay-flow.mjs "$@"
