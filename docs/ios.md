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

## Supabase settings

Sign-in links and invite links still point at the website until deep links are added (a later step in #16). Until then, sign in on the iOS app with the one-time code from the email, which the sign-in screen already supports. Google sign-in will not work in the iOS app until then.

## Not done yet

- Deep links for sign-in and invites.
- Native push for the expiry digest. Web push does not work in the iOS app.
- App icon and splash screen artwork (the Capacitor defaults are in place).
- App Store listing and the first TestFlight build.
