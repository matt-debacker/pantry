# Shelf To Table

Shelf To Table (formerly Pantry) is an iPhone app for tracking a shared household pantry, fridge and freezer: expiry alerts, barcode scanning, a recipe-driven shopping list, and a recipe tracker with import from links.

It is iPhone only. The screens are web code that runs inside the app, so they also open in a browser, which is only for local development. There is no hosted website.

See the [product spec](docs/spec.md).

## Stack

- **App:** React 19 + TypeScript, built with Vite and wrapped as an iOS app with [Capacitor](https://capacitorjs.com/)
- **Data:** Postgres on Supabase, accessed from the app with `@supabase/supabase-js`; row-level security scopes data per household
- **Server functions:** Supabase Edge Functions in `supabase/functions/` (recipe import, recipe ideas from Claude, the daily expiry digest and account deletion)
- **Tooling:** oxlint, Prettier, Vitest + Testing Library, GitHub Actions CI

## Getting started

Requires Node 22.12 or later (see `.nvmrc`). On older 22.x releases, `npm install` silently skips the build tool's native package and `npm run dev` fails.

```sh
npm install
cp .env.example .env.local   # then fill in your Supabase URL and anon key (see docs/supabase-setup.md)
```

- **On an iPhone or the simulator** (needs a Mac with Xcode): `npm run ios:sync`, then `npm run ios:open` and run it from Xcode. [docs/ios.md](docs/ios.md) covers signing, notifications and TestFlight.
- **In a browser**, for quick local testing: `npm run dev`.

The app runs without Supabase configured, keeping data on the device, and shows a notice until the env vars are set.

If a browser keeps showing an old version of the app, clear the site data for `localhost:5173`. Earlier builds installed a service worker that can outlive them.

## Scripts

| Command                | What it does                        |
| ---------------------- | ----------------------------------- |
| `npm run dev`          | Run the app in a browser            |
| `npm run build`        | Type-check and build to `dist/`     |
| `npm run ios:sync`     | Build and copy into the iOS project |
| `npm run ios:open`     | Open the iOS project in Xcode       |
| `npm run preview`      | Serve the production build locally  |
| `npm run lint`         | Lint with oxlint (warnings fail)    |
| `npm run format`       | Format with Prettier                |
| `npm run format:check` | Check formatting without writing    |
| `npm test`             | Run the tests once                  |
| `npm run test:watch`   | Run the tests in watch mode         |
| `npm run eval:suggest` | Compare models on recipe ideas      |

## Project layout

```
src/                 the app's screens and React hooks
  App.tsx            app shell
  platform/          what differs between the iPhone app and a browser
  ui/                shared components and hooks
  ...                one folder per area (inventory/, recipes/, household/, ...)
packages/core/       logic and data access with no React or browser APIs
ios/                 the Xcode project that wraps the app
public/              static files copied into the build
scripts/             developer scripts
supabase/
  migrations/        SQL migrations: tables and RLS policies
  functions/         Edge Functions (check.sh type-checks them; needs Deno)
  tests/             database checks that run in CI
test/                tests, mirroring src/, packages/core/src/ and supabase/functions/
docs/
  spec.md            approved product spec
  evals.md           comparing AI models on recipe ideas
  ios.md             building the iPhone app and uploading to TestFlight
  supabase-setup.md  setting up the database, sign-in and Edge Functions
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
