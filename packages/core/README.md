# @shelftotable/core

Shared logic and data access for Shelf To Table, with no React and no browser APIs, so the web app and a native shell can both use it.

- `inventory/`: units and amounts (`reference`), expiry dates, consumption planning, types, the inventory store and its Supabase version.
- `recipes/`: ingredient parsing (with `modifiers`) and matching, stock checks, ranking what to cook (`rank`), new recipes from Claude (`suggestClient`, whose contract is the Edge Function's `supabase/functions/_shared/suggestions.ts`, and `ideas`, which checks them against the pantry), formatting, types, the recipe store and its Supabase version, link import.
- `shopping/`: shopping line helpers.
- `barcode/`: barcode parsing, Open Food Facts lookup, scan lookup.
- `household/`, `digest/`: Supabase clients for households, invites and digest settings.
- `lib/`: turns Supabase errors into plain errors, and reads an Edge Function's error code.

Import by path, for example `@shelftotable/core/inventory/consume`.

Rule: nothing in here may touch `window`, `document`, `navigator` or `localStorage`. Anything that needs the device goes through `src/platform` in the app and is passed in (the local stores take their `Storage` as an argument).
