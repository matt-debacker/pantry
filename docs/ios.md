# Building the iOS app

The iOS app is the web app inside a [Capacitor](https://capacitorjs.com/) shell. The native project lives in `ios/` and loads the Vite build from `dist/`.

- **App name:** Shelf To Table
- **Bundle ID:** `com.mattdebacker.shelftotable` (permanent once the app is on the App Store)
- **Needs:** a Mac with Xcode, and an Apple Developer account for TestFlight and the App Store.

## Run it

1. Create `.env` from `.env.example` with the Supabase values, as for the web app.
2. `npm install`
3. `npm run ios:sync` builds the web app and copies it into the iOS project.
4. `npm run ios:open` opens the project in Xcode.
5. In Xcode, select the **App** target, then **Signing & Capabilities**, pick your team, and run on a simulator or an iPhone.

Run `npm run ios:sync` again after every web change. The files in `ios/App/App/public` and `capacitor.config.json` are generated and ignored by git.

## Sign-in and invite links

The app owns the address scheme `shelftotable://`.

- **Sign-in:** email links and Google sign-in come back to `shelftotable://auth` with a one-time code (PKCE), which only works on the device that asked for it. In Supabase, **Authentication > URL Configuration > Redirect URLs**, add `shelftotable://auth`. Google opens in Safari's in-app browser, because Google blocks sign-in inside an app's web view.
- **Invites:** the Share button sends the invite code along with a link. Without a website, the link only opens the app when it is tapped on an iPhone that has it installed (and some apps don't make it tappable), so the code matters more: someone without a household pastes the code, or the whole link, into **Have an invite?** on the first screen after sign-in. If you do deploy the web app, set `VITE_PUBLIC_URL` to its address (in `.env`) and shared links will use it.
- **Email links on a phone:** the email link opens whichever app owns it. If the link opens Safari instead of the app, type the one-time code from the email.

## Notifications

Web push does not work in the iOS app, so the app registers with Apple's push service and the `expiry-digest` function sends to that token. The project already has the Push Notifications entitlement (`ios/App/App/App.entitlements`). In Xcode, check **Signing & Capabilities** shows **Push Notifications** after you pick your team. Set up the APNs key and secrets as described in `docs/supabase-setup.md` ("iPhone app notifications"). Push does not work in the simulator, so test on an iPhone.

## Not done yet

- Universal links, so a tapped `https://` invite opens the app directly. They need the deployed web address, an `apple-app-site-association` file served from it, and your Apple Team ID.
- App icon and splash screen artwork (the Capacitor defaults are in place).
- App Store listing and the first TestFlight build.
