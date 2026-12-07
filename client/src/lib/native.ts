import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { Share } from "@capacitor/share";

/** True inside the App Store / Google Play app, false in a normal web browser. */
export const isNativeApp = () => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

/** Open a web address in the phone's in-app browser (native) or a new tab (web). */
export async function openExternal(url: string) {
  if (isNativeApp()) {
    await Browser.open({ url, presentationStyle: "popover" });
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/**
 * Inside the phone app, links that leave LifeLine (giving, livestream, church
 * website, ad photos) open in the in-app browser so members can come straight
 * back. mailto:/tel: and same-site links are left alone.
 */
export function installExternalLinkHandler() {
  if (!isNativeApp()) return;
  document.addEventListener(
    "click",
    event => {
      if (event.defaultPrevented || event.button !== 0) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") return;
      const leavesApp = url.origin !== window.location.origin;
      const newTab = anchor.target === "_blank";
      if (!leavesApp && !newTab) return;
      event.preventDefault();
      void openExternal(url.href);
    },
    true
  );
}

/** Share the LifeLine link with the phone's share sheet, or copy it as a fallback. */
export async function shareLifeLine(): Promise<"shared" | "copied" | "cancelled" | "failed"> {
  const url = `${window.location.origin}/c/wholelife`;
  const title = "WholeLife LifeLine";
  const text = "This week at WholeLife Community Church — the bulletin, devotional and news.";
  try {
    if (isNativeApp()) {
      await Share.share({ title, text, url, dialogTitle: "Share LifeLine" });
      return "shared";
    }
    if (navigator.share) {
      await navigator.share({ title, text, url });
      return "shared";
    }
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch (error) {
    const name = (error as { name?: string; message?: string })?.name ?? "";
    const message = (error as { message?: string })?.message ?? "";
    if (name === "AbortError" || /cancel/i.test(message)) return "cancelled";
    return "failed";
  }
}

/**
 * Inside the phone app: ask once for alert permission, then send the phone's
 * alert token to LifeLine. Tapping an alert opens the bulletin. Does nothing
 * in a normal browser, or until the church turns alerts on.
 */
export async function setupPushAlerts(save: (input: { platform: "ios" | "android"; token: string }) => void) {
  if (!isNativeApp()) return;
  const platform = Capacitor.getPlatform();
  if (platform !== "ios" && platform !== "android") return;
  const { PushNotifications } = await import("@capacitor/push-notifications");
  await PushNotifications.removeAllListeners();
  await PushNotifications.addListener("registration", token => save({ platform, token: token.value }));
  await PushNotifications.addListener("pushNotificationActionPerformed", action => {
    const link = (action.notification.data as { link?: string } | undefined)?.link;
    try {
      const url = new URL(link ?? "/c/wholelife", window.location.href);
      if (url.origin === window.location.origin) window.location.href = url.href;
    } catch {
      /* ignore bad links */
    }
  });
  let status = await PushNotifications.checkPermissions();
  if (status.receive === "prompt" || status.receive === "prompt-with-rationale")
    status = await PushNotifications.requestPermissions();
  if (status.receive === "granted") await PushNotifications.register();
}
