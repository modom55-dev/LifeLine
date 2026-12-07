# LifeLine phone apps (App Store and Google Play)

The iPhone and Android apps are Capacitor shells that open the live LifeLine site
(`capacitor.config.ts` → `server.url`), so bulletin changes reach members without an app update.

- App ID: `org.wholelifechurch.lifeline` · App name: WholeLife LifeLine
- Privacy policy: `/privacy/` · Support: `/support/` (static pages in `client/public`)
- The Capacitor CLI needs Node 24 or newer. The web server and Docker build still run on Node 22.

## Build
```sh
pnpm install
APP_URL=https://<production address> pnpm mobile:sync   # build + copy config into ios/ and android/
pnpm mobile:ios       # opens Xcode (Mac only) → set Team, Signing, then Product → Archive
pnpm mobile:android   # opens Android Studio → Build → Generate Signed App Bundle
```

## Still to do before submitting
1. App icons and splash screens from a 1024×1024 source (`npx @capacitor/assets generate`).
2. Push notifications: create the Firebase project, add `google-services.json` (Android) and
   `GoogleService-Info.plist` + an APNs key (iOS), store device tokens on the server, and add a
   "Send alert" panel to the owner workspace.
3. Open giving and livestream links with `@capacitor/browser`; native share with `@capacitor/share`.
4. Turn off the pilot restriction and remove sample-data labels before the public release.
5. A reviewer path: Apple and Google must be able to open the member view without an invitation.
