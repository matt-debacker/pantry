# Shelf To Table App — One-Page Spec

Approved Dec 6, 2026

## Overview

Shelf To Table (formerly Pantry) is a phone-friendly web app that keeps one shared household inventory of food across pantry, fridge and freezer. It warns you before food expires, builds the shopping list from the recipes you plan to cook plus anything added by hand, and keeps a record of the recipes the household cooks.

**Goal for v1:** less food thrown out and fewer duplicate purchases, with adding an item taking under 10 seconds by barcode scan.

## Users

The app serves one household sharing one inventory. A person creates a household and invites others by link or email; everyone in it sees and edits the same items, list and recipes.

- **Roles:** every member has equal rights in v1, so there is no admin or viewer split.
- **Accounts:** sign-in by email link or Google, with each person on their own login.
- **Sync:** changes show up on other members' devices within a few seconds, so two people shopping see the same list.

## Platform

v1 is an iPhone app: a mobile-first React app inside a [Capacitor](https://capacitorjs.com/) shell (see [ios.md](ios.md)). It also runs in a browser, but only for local testing.

- **Camera:** barcode scanning and recipe photo capture use the phone camera through the app's web view.
- **Notifications:** sent through Apple's push service. Browsers get none.
- **Offline:** the inventory and shopping list can be viewed offline, and edits sync when back online.

## v1 features

Six features ship in v1, listed in build order.

| Feature | What it does | Notes |
| --- | --- | --- |
| Inventory | Items with name, quantity and unit (US and metric weights and volumes, plus count-style units like cans, bags and jars; see `public.units`), location (pantry, fridge, freezer), expiry date and category | Manual add always available; search and filter by location |
| Barcode scan | Scan a product barcode to fill in name, brand and size | Lookup from an open product database such as Open Food Facts; unknown codes fall back to manual entry and are remembered for the household |
| Expiry alerts | One daily digest of items expiring in the next 3 days, plus a list of anything already expired | iPhone notification; each member picks the time |
| Shopping list | Shared list filled per recipe: pick a recipe you want to cook and its missing ingredients are added. Anyone can also add one-off items (bread, yogurt) | No automatic low-stock suggestions. Bought items can be added to inventory one at a time or all together; each item shows which recipe it is for |
| Recipe tracker | Log recipes the household has cooked, with date cooked, rating and notes | Shows which ingredients are in stock and adds missing ones to the shopping list. Marking a recipe as cooked subtracts its ingredients from inventory, with units converted where possible |
| Receipt scanning | Photograph a grocery receipt and add everything on it at once | AI reads up to three photos, which are not kept. The user reviews the items before saving, fixes are remembered for the next receipt, and matching items come off the shopping list |
| Recipe import | Add a recipe from a website link or a photo of a recipe (cookbook page or card) | Website: read the page's structured recipe data. Photo: text recognition plus AI to split title, ingredients and steps, with the user reviewing before saving |

### Inventory rules

- **Expiry date entry:** barcodes carry no expiry date, so adding an item opens a date picker pre-filled with a default shelf life for its category (for example, dairy 7 days). A new item's category is guessed from its name; when the name doesn't settle it, the person picks one before a date is suggested.
- **Batches:** the same product bought on different days is stored as separate batches, each with its own quantity and expiry. Alerts and recipe use draw from the soonest-expiring batch first.
- **Quick use:** every item has "Used some" (enter an amount) and "Used it up" actions, so food eaten outside a logged recipe still comes off the inventory.
- **Ingredient matching:** when a recipe is marked cooked, the app matches each ingredient to an inventory item ("2 cups flour" to "All-purpose flour, 5 lb"), converts units, and shows a confirm screen before subtracting. Confirmed matches are remembered for next time.

## Later, not in v1

- Recipe ideas from what's in stock ("what can I make tonight?")
- Meal planning calendar
- Native iOS and Android apps
- Price tracking and cost splitting between members
- Nutrition information

## Decisions

- **Alerts:** a daily digest at a time each member chooses is enough; no same-day extra alerts.
- **Cooking:** marking a recipe as cooked subtracts its ingredients from inventory.
- **Units:** quantities carry units in v1.

## Hosting

The recommended setup is a managed host on free tiers, rather than AWS or the Raspberry Pi.

| Option | Fit | Trade-off |
| --- | --- | --- |
| **Vercel for the web app + Supabase for data (recommended)** | Supabase gives a Postgres database, sign-in, real-time sync between phones and photo storage out of the box. Free tiers should cover one household | Two services to sign up for; check free-tier limits at build time |
| Raspberry Pi at home | Free, and the data stays in your house | Push notifications and the camera need HTTPS, so the Pi must be exposed through something like Cloudflare Tunnel. You own backups, uptime and updates |
| AWS | Scales far past what a household needs | More setup (sign-in, database, hosting, push are separate services) and easier to run up a surprise bill |

Alert emails would go through a transactional email service such as Resend or Amazon SES. The app can move to the Pi later, since Supabase can be self-hosted.

## Tech stack

The stack is a React front end talking straight to a Postgres database, with no custom API server.

- **Front end:** React with TypeScript, built with Vite and wrapped as an iPhone app with Capacitor.
- **Database:** Postgres on Supabase. Tables for households, members, items, shopping list, recipes and cook log.
- **Data access:** the React app reads and writes through the Supabase client library. Database row-level security rules make sure each household sees only its own data, which replaces most of what an API layer would do.
- **Server functions:** a few small Supabase Edge Functions, only for work that can't run in the browser:
  - Recipe import from a website link (fetching another site's page needs a server)
  - Recipe import from a photo (keeps the AI service key off the phone)
  - The daily expiry digest (a scheduled job that sends push and email)
- **Barcode lookup:** called from the browser against Open Food Facts, with household-saved codes in Postgres.
