#!/bin/sh
# Type-checks each Edge Function from its entry file, with its own deno.json. Needs Deno.
set -e
cd "$(dirname "$0")"
for entry in */index.ts; do
  (cd "$(dirname "$entry")" && deno check --no-lock --node-modules-dir=none index.ts)
done
