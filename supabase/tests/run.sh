#!/usr/bin/env bash
# Applies the migrations to an empty Postgres database and runs the RLS check.
# Usage: PGHOST=... PGUSER=... PGPASSWORD=... PGDATABASE=... supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
psql() { command psql -X -q -v ON_ERROR_STOP=1 "$@"; }
psql -f tests/local-stub.sql
for migration in migrations/*.sql; do
  psql -f "$migration"
done
for check in tests/*-check.sql; do
  psql -t -f "$check"
done
