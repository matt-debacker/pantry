# Supabase

- `migrations/` holds SQL migrations (tables and row-level security policies), applied with `supabase db push`.
- `functions/` holds Edge Functions. v1 plans three: recipe import from a link, recipe import from a photo, and the daily expiry digest.
- `tests/` holds a row-level security check that runs on a plain local Postgres: create an empty database, run `local-stub.sql`, then every file in `migrations/` in order, then `rls-check.sql`, and compare the output with the `expect` notes.

See [docs/supabase-setup.md](../docs/supabase-setup.md) for connecting a project and turning on sign-in.
