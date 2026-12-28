# Building the iOS app

The iOS app is the web app inside a [Capacitor](https://capacitorjs.com/) shell. The native project lives in `ios/` and loads the Vite build from `dist/`.

- **App name:** Shelf To Table
- **Bundle ID:** `com.mattdebacker.shelftotable` (permanent once the app is on the App Store)
- **Devices:** iPhone only, in portrait. There is no iPad or landscape layout.
- **Needs:** a Mac with Xcode, and an Apple Developer account for TestFlight and the App Store.

## Run it

1. Create `.env` from `.env.example` with the Supabase values, as for the web app.
2. `npm install`
3. `npm run ios:sync` builds the web app and copies it into the iOS project.
4. `npm run ios:open` opens the project in Xcode.
5. In Xcode, select the **App** target, then **Signing & Capabilities**, check the team is filled in (the project sets it to `654L84328D`), and run on a simulator or an iPhone. If Xcode says it has no account for the team, sign in under **Xcode > Settings > Accounts**.

Run `npm run ios:sync` again after every web change. The files in `ios/App/App/public` and `capacitor.config.json` are generated and ignored by git.

## Sign-in and invite links

The app owns the address scheme `shelftotable://`.

- **Sign-in:** email links and Google sign-in come back to `shelftotable://auth` with a one-time code (PKCE), which only works on the device that asked for it. In Supabase, **Authentication > URL Configuration > Redirect URLs**, add `shelftotable://auth`. Google opens in Safari's in-app browser, because Google blocks sign-in inside an app's web view.
- **Sign in with Apple:** the only way in that the app shows for now (#157). `ios/App/App/AppleSignInPlugin.swift` opens Apple's sheet, and the App ID needs the **Sign in with Apple** capability. The project already has the entitlement, so with automatic signing Xcode adds the capability on the next build. Set up Supabase as described in `docs/supabase-setup.md` ("Sign in with Apple"). To bring email and Google back, set `offersEmailAndGoogle` to `true` in `src/platform/native.ts`.
- **Invites:** the Share button sends the invite code along with a link. Without a website, the link only opens the app when it is tapped on an iPhone that has it installed (and some apps don't make it tappable), so the code matters more: the person invited pastes the code, or the whole link, into **Have an invite?**, which is on the first screen after sign-in for someone new and on the **Household** tab for someone who already has a household. If you do deploy the web app, set `VITE_PUBLIC_URL` to its address (in `.env`) and shared links will use it.
- **Email links on a phone:** the email link opens whichever app owns it. If the link opens Safari instead of the app, type the one-time code from the email.

## Notifications

The app registers with Apple's push service and the `expiry-digest` function sends to that token. The project already has the Push Notifications entitlement (`ios/App/App/App.entitlements`). In Xcode, check **Signing & Capabilities** shows **Push Notifications**. Set up the APNs key and secrets as described in `docs/supabase-setup.md` ("iPhone app notifications"). Push does not work in the simulator, so test on an iPhone.

Signing out deletes this phone's token from `device_tokens` and unregisters the phone from Apple's push service. Offline, or on a slow connection, the token can stay in the table, and unregistering is what keeps the digest off the phone (checked on an iPhone in #185). The digest function deletes the token if Apple reports it as gone. Signing in again registers the phone if that account has the digest on.

## Upload to TestFlight

1. In [App Store Connect](https://appstoreconnect.apple.com/apps), create the app once: **+ > New App**, platform iOS, bundle ID `com.mattdebacker.shelftotable`.
2. Run `npm run ios:sync`, then `npm run ios:open`.
3. In Xcode, raise **Build** under the **App** target's **General** tab. Every upload needs a number that hasn't been used for that version.
4. Choose **Any iOS Device (arm64)** as the destination, then **Product > Archive**.
5. In the Organizer window, choose **Distribute App > App Store Connect**, then upload.
6. When the build has finished processing, add testers in the app's **TestFlight** tab.

`Info.plist` sets `ITSAppUsesNonExemptEncryption` to `false`, because the app only uses standard encryption such as HTTPS. That skips the export question on every upload; change it if the app ever adds its own encryption.

## Not done yet

- Universal links, so a tapped `https://` invite opens the app directly. They need the deployed web address and an `apple-app-site-association` file served from it.
- App icon and splash screen artwork (the Capacitor defaults are in place).
- App Store listing and the first TestFlight build.
