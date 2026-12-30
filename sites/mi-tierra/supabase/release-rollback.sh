#!/usr/bin/env bash
# Prints the way back as one transaction: drops both schemas and loads the snapshot in their place.
# It connects to nothing. Only for a release with no new orders since. RELEASE.md says how.
set -euo pipefail
[ -s "${1:-}" ] && grep -q '^CREATE SCHEMA mt_private;$' "$1" && grep -q '^CREATE TABLE public.mi_tierra_orders ' "$1" || { echo 'Give the snapshot file taken before the release' >&2; exit 1; }
echo '\set ON_ERROR_STOP on'
echo 'begin;'
echo "set local lock_timeout='10s';"
echo 'drop schema mt_private cascade;'
echo 'drop schema public cascade;'
grep -vE '^\\(un)?restrict ' "$1"
echo 'grant usage on schema public to public;'
echo 'create extension if not exists pgcrypto schema public;'
echo 'commit;'
