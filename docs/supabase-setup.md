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
- **Redirect URLs:** add `http://localhost:5173/**` for local development, plus any Vercel preview address pattern you use (for example `https://*-your-team.vercel.app`).

## 3. Email link with a code

The sign-in email carries both a link and a one-time code. The code is there because a link tapped in the phone's mail app opens the regular browser, not the app installed on the home screen, so the installed app can't receive the sign-in. Typing the code into the app works everywhere.

Supabase only lets you edit email templates once a custom SMTP sender is set up (**Authentication > Emails > SMTP Settings**), so set that up first, for example with Resend, which the spec already plans for alert emails. Until then, emails use Supabase's default template, which has the link but no code.

Then, in **Authentication > Emails > Templates**, edit both **Magic link** and **Confirm signup** so they include the code as well as the link, for example:

```html
<h2>Sign in to Pantry</h2>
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

## 5. Vercel

In the Vercel project's **Settings > Environment Variables**, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for Production and Preview, then redeploy.

References: [Passwordless email sign-in](https://supabase.com/docs/guides/auth/passwordless-login/auth-email-otp), [Sign in with Google](https://supabase.com/docs/guides/auth/social-login/auth-google?platform=web), [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).

## 6. Edge Functions

Recipe import from a link runs in the `import-recipe` Edge Function (`supabase/functions/import-recipe/`), because the browser can't fetch other sites' pages. It needs no secrets: `SUPABASE_URL` and `SUPABASE_ANON_KEY` are provided by Supabase.

To deploy it without the Supabase CLI:

1. In the Supabase dashboard, open **Edge Functions > Deploy a new function > Via Editor**.
2. Name it `import-recipe`.
3. Add the three files from `supabase/functions/import-recipe/` (`index.ts`, `handler.ts`, `extract.ts`) with the same names, then **Deploy function**.

With the CLI it is `supabase functions deploy import-recipe`. Redeploy after any change to those files.
