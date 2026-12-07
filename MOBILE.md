# LifeLine phone apps (App Store and Google Play)

The iPhone and Android apps are Capacitor shells that open the live LifeLine site
(`capacitor.config.ts` → `server.url`), so bulletin changes reach members without an app update.

- App ID: `org.wholelifechurch.lifeline` · Store name: WholeLife Community Church · Name on the phone: WholeLife Church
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
1. ~~App icons and splash screens~~ Done: sources in `assets/`; regenerate with
   `npx @capacitor/assets generate --iconBackgroundColor '#ffffff' --iconBackgroundColorDark '#0b2c4d' --splashBackgroundColor '#ffffff' --splashBackgroundColorDark '#0b2c4d'`.
2. Push notifications: create the Firebase project, add `google-services.json` (Android) and
   `GoogleService-Info.plist` + an APNs key (iOS), store device tokens on the server, and add a
   "Send alert" panel to the owner workspace.
3. ~~Giving/livestream links and sharing~~ Done: `client/src/lib/native.ts` opens off-site links in the
   in-app browser and powers the "Share LifeLine" button. Native-only paths are inert on the web.
4. ~~Pilot restriction / reviewer path~~ Done: LifeLine is launched, so the member view opens without
   an invitation for members and store reviewers alike.
