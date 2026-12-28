# Supabase and sign-in setup

How to connect the app to a Supabase project and turn on sign-in by email link and Google. Nothing secret is committed: the app only needs the project URL and the anon (public) key, and those live in `.env.local`, which git ignores.

## 1. Create the project

1. Sign up at [supabase.com](https://supabase.com) and create a project (the free tier covers one household).
2. In **Project Settings > API**, copy the **Project URL** and the **anon public** key.
3. In the repo, `cp .env.example .env.local` and paste them in.
4. Apply the database migrations from `supabase/migrations/`, either with the Supabase CLI (`supabase link --project-ref <ref>` then `supabase db push`) or by pasting each file, oldest first, into the dashboard's SQL editor.

## 2. Allowed return addresses

Supabase only sends people back to addresses on its allow list after they tap an email link or finish Google sign-in.

In **Authentication > URL Configuration**:

- **Site URL:** the production address, for example `https://pantry.vercel.app`.
- **Redirect URLs:** add `http://localhost:5173/**` for local development, plus any Vercel preview address pattern you use (for example `https://*-your-team.vercel.app`). For the iOS app, also add `shelftotable://auth`.

## 3. Email link with a code

The sign-in email carries both a link and a one-time code. The code is there because a link tapped in the phone's mail app opens the regular browser, not the app installed on the home screen, so the installed app can't receive the sign-in. Typing the code into the app works everywhere.

Supabase only lets you edit email templates once a custom SMTP sender is set up (**Authentication > Emails > SMTP Settings**), so set that up first, for example with Resend, which the spec already plans for alert emails. Until then, emails use Supabase's default template, which has the link but no code.

Then, in **Authentication > Emails > Templates**, edit both **Magic link** and **Confirm signup** so they include the code as well as the link, for example:

```html
<h2>Sign in to Shelf To Table</h2>
<p><a href="{{ .ConfirmationURL }}">Tap here to sign in</a></p>
<p>Or enter this code in the app: <strong>{{ .Token }}</strong></p>
```

The code's length is a project setting (**Authentication > Sign In / Providers > Email**); the app accepts 6 to 10 digits. Codes and links expire after an hour by default.

Supabase's built-in email sender is rate-limited to a few emails an hour and meant for testing, which is another reason to set up custom SMTP before inviting the household.

## 4. Google sign-in

In the [Google Cloud console](https://console.cloud.google.com):

1. Create a project (or pick one) and open **Google Auth Platform**.
2. Set up the consent screen: **Audience** (External, then add yourself as a test user or publish it), and under **Data Access** add the `openid` scope.
3. Under **Clients > Create client**, choose **Web application**.
   - **Authorized JavaScript origins:** your production origin and `http://localhost:5173`.
   - **Authorized redirect URIs:** `https://<project-ref>.supabase.co/auth/v1/callback` (copy it from the Google provider page in Supabase).
4. Copy the Client ID and Client Secret.

In Supabase, open **Authentication > Sign In / Providers > Google**, turn it on, paste the ID and secret, and save. The secret stays in Supabase, never in this repo.

### Sign in with Apple (iOS app)

The iOS app signs in through Apple's own sheet, so there's no Apple secret to make or renew.

1. Run the migration `supabase/migrations/20261227000000_apple_names.sql`, the same way as the other migrations.
2. In Supabase, open **Authentication > Sign In / Providers > Apple** and turn it on.
3. Under **Client IDs**, enter `com.mattdebacker.shelftotable`. Leave the secret key empty, and save.

The website doesn't offer Sign in with Apple; that would need a Services ID and a secret renewed every 6 months. Someone who shares the same email address with Apple that they used before gets their existing account. Someone who picks **Hide My Email** gets a new one.

## 5. Vercel

In the Vercel project's **Settings > Environment Variables**, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for Production and Preview, then redeploy.

References: [Passwordless email sign-in](https://supabase.com/docs/guides/auth/passwordless-login/auth-email-otp), [Sign in with Google](https://supabase.com/docs/guides/auth/social-login/auth-google?platform=web), [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).

## 6. Edge Functions

Recipe import from a link runs in the `import-recipe` Edge Function (`supabase/functions/import-recipe/`), because the browser can't fetch other sites' pages. It needs no secrets: `SUPABASE_URL` and `SUPABASE_ANON_KEY` are provided by Supabase. It reads ingredient sections from pages built with WP Recipe Maker, Tasty Recipes, Mediavine Create or Dotdash Meredith's markup (Allrecipes, Serious Eats), and from heading lines such as "For the curd:".

This function shares files with others through `_shared/`, so deploy it with the CLI. In Terminal, in the repo folder, run `npx supabase@latest login`, then `npx supabase@latest functions deploy import-recipe --use-api --remote=<project-ref>`. Redeploy after any change to its files or `_shared/http.ts`.

### Daily expiry digest

The `expiry-digest` function (`supabase/functions/expiry-digest/`) sends each member's daily digest to their iPhones. Supabase Cron calls it every hour; each member gets at most one digest a day, at the hour they chose, and none when nothing is expiring.

1. **Add the secrets** for Apple's push service, as in the next section. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase.
2. **Deploy it.** This function shares files with others through `_shared/`, so use the CLI. In Terminal, in the repo folder, run `npx supabase@latest login`, then `npx supabase@latest functions deploy expiry-digest --use-api --remote=<project-ref>`.
3. **Schedule it.** In **SQL Editor**, run this with your project's URL and anon (publishable) key, the same values as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local`:

   ```sql
   create extension if not exists pg_cron;
   create extension if not exists pg_net;
   select cron.schedule(
     'expiry-digest', '0 * * * *',
     $$ select net.http_post(
          url := 'https://<project-ref>.supabase.co/functions/v1/expiry-digest',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer <anon key>'),
          body := '{}'::jsonb,
          timeout_milliseconds := 30000) $$);
   ```

   To check it: `select * from net._http_response order by created desc limit 5;` shows each run's answer, such as `{"members":1,"sent":1,"failed":0,"removed":0,"retrying":0,"noPhone":0,"skipped":0}`. If the answers are `401`, open the function's **Details** and turn off **Verify JWT**; that is safe here, because a call only sends digests that are already due. To stop the schedule: `select cron.unschedule('expiry-digest');`.

### iPhone app notifications

The digest reaches iPhones through Apple's push service.

1. **Run the migration** `supabase/migrations/20261219000000_device_tokens.sql` (it adds the `device_tokens` table and `save_device_token` function), the same way as the other migrations.
2. **Make an APNs key.** In [Apple Developer > Certificates, Identifiers & Profiles > Keys](https://developer.apple.com/account/resources/authkeys/list), create a key with **Apple Push Notifications service (APNs)** enabled and download the `.p8` file (Apple only lets you download it once). Note its **Key ID** and your **Team ID** (Membership details).
3. **Add the secrets** in **Edge Functions > Secrets**: `APNS_KEY_P8` (the whole contents of the `.p8` file), `APNS_KEY_ID`, `APNS_TEAM_ID`, and optionally `APNS_BUNDLE_ID` (defaults to `com.mattdebacker.shelftotable`). TestFlight and App Store builds need a key that covers **Production**; builds run from Xcode need **Sandbox**. Choose **Sandbox & Production** if Apple offers it, otherwise **Production**. The function takes a single key, so with a Production-only key, notifications don't reach builds run from Xcode.
4. **Redeploy `expiry-digest`** the same way as before.

Without the APNs secrets the function sends no notifications and leaves iPhone tokens alone.

Members turn the digest on under **Household > Daily expiry digest**, which asks the phone for permission and saves the hour in their own time zone. In a browser the setting can be changed, but no notifications arrive there.

### Invite notifications

The `send-notifications` function (`supabase/functions/send-notifications/`) pushes household invites to the person invited, and tells a household when someone joins. The app calls it right after either. It uses the same secrets as the daily digest, so set that up first.

1. **Run the migration** `supabase/migrations/20261229000000_invite_notifications.sql`, the same way as the other migrations.
2. **Deploy it** with the CLI. In Terminal, in the repo folder, run `npx supabase@latest functions deploy send-notifications --use-api --remote=<project-ref>`. Leave **Verify JWT** on.

### Account deletion

The `delete-account` function (`supabase/functions/delete-account/`) deletes the account of whoever calls it, and their household if nobody else is in it. For people who used Sign in with Apple, it also ends the app's access to their Apple Account, which needs a key from Apple. Without the key, deletion still works, but that access is left on.

1. **Run the migration** `supabase/migrations/20261227010000_delete_account.sql`, the same way as the other migrations.
2. **Make a key.** In [Apple Developer > Certificates, Identifiers & Profiles > Keys](https://developer.apple.com/account/resources/authkeys/list), create a key with **Sign in with Apple** enabled, choose **Configure** and pick the app's ID as the primary App ID. Download the `.p8` file (Apple only lets you download it once) and note its **Key ID**.
3. **Add the secrets** in **Edge Functions > Secrets**: `APPLE_SIGN_IN_KEY_P8` (the whole contents of the `.p8` file), `APPLE_SIGN_IN_KEY_ID`, `APPLE_TEAM_ID`, and optionally `APPLE_CLIENT_ID` (defaults to `com.mattdebacker.shelftotable`). Keep the key out of chat and commits.
4. **Deploy it** with the CLI. In Terminal, in the repo folder:

   ```sh
   npx supabase@latest login
   npx supabase@latest functions deploy delete-account --use-api --remote=<project-ref>
   ```

### Recipe photos

Photos of imported recipes are kept in a private Storage bucket that only the recipe's household can read. The `clean-photos` function (`supabase/functions/clean-photos/`) deletes the ones no recipe uses, after a recipe, household or account is deleted. It needs no secrets.

1. **Run the migration** `supabase/migrations/20270102000000_recipe_photos.sql`, the same way as the other migrations. It makes the bucket too.
2. **Deploy it** with the CLI. In Terminal, in the repo folder, run `npx supabase@latest functions deploy clean-photos --use-api --remote=<project-ref>`.
3. **Schedule it** in **SQL Editor**, like the daily digest above, which also turns on the two extensions this needs:

   ```sql
   select cron.schedule(
     'clean-photos', '30 * * * *',
     $$ select net.http_post(
          url := 'https://<project-ref>.supabase.co/functions/v1/clean-photos',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer <anon key>'),
          body := '{}'::jsonb,
          timeout_milliseconds := 30000) $$);
   ```

   Each run answers with how many unused photos it found and deleted, such as `{"unused":0,"deleted":0}`.

   The anon key is public, so anyone could start a run. That does no harm: the function takes no input, and it only ever deletes photos that are over an hour old and that no recipe uses.

### AI recipe suggestions (optional)

The `suggest-recipes` function (`supabase/functions/suggest-recipes/`) asks Claude for new recipes that use what's in the pantry, expiring food first. The "What can I cook?" ranking of saved recipes works without it.

1. **Run the migration** `supabase/migrations/20261226000000_ai_suggestions.sql`, the same way as the other migrations.
2. **Make an API key.** In the [Claude Console](https://platform.claude.com/), buy a small amount of credit under [Billing](https://platform.claude.com/spending/billing) and leave auto-reload off, so the credit is the most it can ever spend. This is billed separately from a Claude subscription. Then create a key under [API keys](https://platform.claude.com/keys/api-keys), scoped to one workspace.
3. **Add the secret.** In the Supabase dashboard, open **Edge Functions > Secrets** and add `ANTHROPIC_API_KEY`. Keep the key out of chat and commits.
4. **Deploy it.** This function shares files with others through `_shared/`, so use the CLI. In Terminal, in the repo folder:

   ```sh
   npx supabase@latest login
   npx supabase@latest functions deploy suggest-recipes --use-api --remote=<project-ref>
   ```

#### Feedback on suggestions

More like this, less like this and Not tonight on each suggestion need `supabase/migrations/20270107000000_suggestion_feedback.sql`. Run it, then deploy `suggest-recipes` again, both before installing the app build that has the feedback buttons: the older function refuses a request that carries feedback.

The only feedback Claude sees is the titles of its own ideas marked more or less like this, with the reason. Feedback on saved recipes and the cook log stay in the household's database.

#### Recipe import from a photo

The `import-recipe-photo` function (`supabase/functions/import-recipe-photo/`) has Claude read the recipe in a photo. It uses the same key, setting, daily cap, log and optional secrets as the suggestions, so set those up first, and [photo storage](#recipe-photos) for keeping the photo. Then deploy it the same way: `npx supabase@latest functions deploy import-recipe-photo --use-api --remote=<project-ref>`. Redeploy every function that asks Claude after a change to `_shared/ai.ts`, `_shared/aiHandler.ts` or `_shared/aiDeps.ts`.

#### Receipt scanning

The `scan-receipt` function (`supabase/functions/scan-receipt/`) has Claude read the items on a grocery receipt, from up to three photos. The photos are never stored. It uses the same key, setting, daily cap, log and optional secrets as the suggestions, so set those up first.

1. **Run the migration** `supabase/migrations/20270104000000_receipts.sql`, the same way as the other migrations. It adds the remembered receipt lines and the function that saves a checked receipt.
2. **Deploy it** the same way: `npx supabase@latest functions deploy scan-receipt --use-api --remote=<project-ref>`.

#### Trying it

Turn on **Use AI for recipes and receipts** under **AI for recipes and receipts** on the **Household** tab, open **Recipes > What can I cook?** and press **Suggest something new**, or tap **+** and **Import from photo** or **Scan receipt**. The setting is off by default and applies to the whole household. Each press, recipe photo or receipt is one call.

Optional secrets, each with a default: `AI_MODEL` (`claude-haiku-5-5`), `AI_EFFORT` (`low`; also `medium` or `high`) and `AI_DAILY_CAP` (`50` calls per household in 24 hours; `0` stops all calls).

Every call is logged in `ai_calls`. To see the last ones, run this in **SQL Editor**:

```sql
select started_at, model, outcome, stop_reason, input_tokens, output_tokens, latency_ms
from ai_calls order by started_at desc limit 20;
```

An `outcome` of `rejected` usually means the key is wrong or the credit has run out; the function's **Logs** show the status.
