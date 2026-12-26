# Supabase

- `migrations/` holds SQL migrations (tables and row-level security policies), applied with `supabase db push`.
- `functions/` holds Edge Functions. v1 plans three: recipe import from a link (`import-recipe`, see [deploying](../docs/supabase-setup.md#6-edge-functions)), recipe import from a photo, and the daily expiry digest. `suggest-recipes` adds AI recipe suggestions, and `_shared/` holds code functions share, such as the AI provider wrapper.
- `tests/` holds a row-level security check that runs in CI on a plain Postgres 16: `tests/run.sh` applies `local-stub.sql` (stand-ins for Supabase's auth schema and roles), every migration, then each `*-check.sql` (`rls-check.sql` for data isolation, `sharing-check.sql` for invites and leaving, `use-some-check.sql` for "Used some", `recipes-check.sql` for recipes, the cook log and the shopping list, `expiry-digest-check.sql` for digest settings and who gets a digest when, `ai-suggestions-check.sql` for the AI setting, daily cap and call log), which fail on the first broken rule. Run it locally with the usual `PGHOST`/`PGUSER`/`PGDATABASE` variables pointing at an empty database.

See [docs/supabase-setup.md](../docs/supabase-setup.md) for connecting a project and turning on sign-in.
