#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
# Disposable database only; accepts the same psql command as run.sh.
bash tests/db/run.sh "$@"
"$@" -v ON_ERROR_STOP=1 < supabase/multi-driver.sql
"$@" -v ON_ERROR_STOP=1 < tests/db/multi-driver.sql
