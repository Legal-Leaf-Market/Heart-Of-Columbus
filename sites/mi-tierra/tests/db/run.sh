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
