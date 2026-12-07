import type { CapacitorConfig } from "@capacitor/cli";

// The phone apps open the live LifeLine site, so members always see the
// current bulletin without an app update. Set APP_URL to the production
// address before running `pnpm mobile:sync`.
const appUrl =
  process.env.APP_URL || "https://lifeline-production-b479796c.up.railway.app";

const config: CapacitorConfig = {
  appId: "org.wholelifechurch.lifeline",
  appName: "WholeLife LifeLine",
  webDir: "dist/public",
  server: {
    url: `${appUrl}/c/wholelife`,
    cleartext: false,
  },
  ios: {
    contentInset: "automatic",
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
