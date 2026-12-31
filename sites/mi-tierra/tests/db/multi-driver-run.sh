#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
# Disposable database only. The base CI proof now includes the multi-driver migration and recovery suite.
bash tests/db/run.sh "$@"
