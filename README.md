# Pantry

A phone-friendly web app for tracking a shared household pantry, fridge and freezer: expiry alerts, barcode scanning, a recipe-driven shopping list, and a recipe tracker with import from links and photos.

See the [product spec](docs/spec.md).

## Stack

- **Front end:** React 19 + TypeScript, built with Vite, installable as a PWA (`vite-plugin-pwa`)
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
  test/setup.ts      Vitest setup (jest-dom matchers)
supabase/
  migrations/        SQL migrations: tables and RLS policies
  functions/         Edge Functions
docs/spec.md         approved product spec
```
