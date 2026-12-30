#!/usr/bin/env bash
# Prints the whole database release as one transaction, so either every file applies or none does.
# It connects to nothing. RELEASE.md says when and how to use the output.
set -euo pipefail
cd "$(dirname "$0")"
echo '\set ON_ERROR_STOP on'
echo 'begin;'
echo "set local lock_timeout='10s';"
while read -r f; do
  [ "$(grep -c '^begin;$' "$f.sql") $(grep -c '^commit;$' "$f.sql")" = '1 1' ] || { echo "$f.sql is not one transaction" >&2; exit 1; }
  echo "-- file: $f.sql"
  sed -E '/^(begin|commit);$/d' "$f.sql"
done < release-order.txt
echo 'commit;'
