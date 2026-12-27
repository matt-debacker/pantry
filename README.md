# Shelf To Table

Shelf To Table (formerly Pantry) is a phone-friendly web app for tracking a shared household pantry, fridge and freezer: expiry alerts, barcode scanning, a recipe-driven shopping list, and a recipe tracker with import from links and photos.

See the [product spec](docs/spec.md).

## Stack

- **Front end:** React 19 + TypeScript, built with Vite and wrapped as an iPhone app with Capacitor (see [docs/ios.md](docs/ios.md)); a browser is only for local testing
- **Data:** Postgres on Supabase, accessed from the browser with `@supabase/supabase-js`; row-level security scopes data per household
- **Server functions:** Supabase Edge Functions in `supabase/functions/` (recipe import and the daily expiry digest)
- **Hosting:** Vercel for the web app, Supabase for data
- **Tooling:** oxlint, Prettier, Vitest + Testing Library, GitHub Actions CI

## Getting started

Requires Node 22.12 or later (see `.nvmrc`). On older 22.x releases, `npm install` silently skips the build tool's native package and `npm run dev` fails.

```sh
npm install
cp .env.example .env.local   # then fill in your Supabase URL and anon key (see docs/supabase-setup.md)
npm run dev
```

The app runs without Supabase configured and shows a notice until the env vars are set.

If a browser keeps showing an old version of the app, clear the site data for `localhost:5173`. Earlier builds installed a service worker that can outlive them.

## Scripts

| Command                | What it does                       |
| ---------------------- | ---------------------------------- |
| `npm run dev`          | Start the dev server               |
| `npm run build`        | Type-check and build to `dist/`    |
| `npm run preview`      | Serve the production build locally |
| `npm run lint`         | Lint with oxlint (warnings fail)   |
| `npm run format`       | Format with Prettier               |
| `npm run format:check` | Check formatting without writing   |
| `npm test`             | Run the tests once                 |
| `npm run test:watch`   | Run the tests in watch mode        |

## Project layout

```
src/
  App.tsx            app shell
  lib/supabase.ts    shared Supabase client
test/
  setup.ts           Vitest setup (jest-dom matchers)
  ...                tests, mirroring src/ (test/household/ tests src/household/)
supabase/
  migrations/        SQL migrations: tables and RLS policies
  functions/         Edge Functions (check.sh type-checks them; needs Deno)
docs/spec.md         approved product spec
```

## Automatic PR review

Every pull request is reviewed by an independent Claude through
`.github/workflows/claude-review.yml` ([Claude Code Action](https://github.com/anthropics/claude-code-action)).
It runs when a PR is opened, reopened, marked ready for review, or gets new
commits, and posts inline comments plus a summary comment. It runs on a Claude
Pro or Max subscription: run `claude setup-token` in Claude Code, then save the
token it prints as a `CLAUDE_CODE_OAUTH_TOKEN` repository secret (Settings →
Secrets and variables → Actions). Reviews count toward the plan's usage limits.
The [Claude GitHub App](https://github.com/apps/claude) must be installed on the
repo.
