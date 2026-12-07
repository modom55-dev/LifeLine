import http2 from "node:http2";
import { and, desc, eq, inArray, count } from "drizzle-orm";
import { importPKCS8, SignJWT } from "jose";
import { z } from "zod";
import { pushAlerts, pushDevices } from "../drizzle/schema";

/**
 * Church alerts to the LifeLine phone apps.
 * Android: Firebase Cloud Messaging (HTTP v1) with a service-account key.
 * iPhone: Apple Push Notification service directly, with a .p8 key.
 * Nothing is sent, and the apps don't ask for permission, until configured.
 */
const read = (key: string) => (process.env[key] ?? "").trim();
const list = (key: string) =>
  read(key)
    .split(",")
    .map(v => v.trim().toLowerCase())
    .filter(Boolean);

type ServiceAccount = { project_id: string; client_email: string; private_key: string; token_uri?: string };

function serviceAccount(): ServiceAccount | null {
  const raw = read("FIREBASE_SERVICE_ACCOUNT");
  if (!raw) return null;
  try {
    const json = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
    return json.project_id && json.client_email && json.private_key ? json : null;
  } catch {
    return null;
  }
}

export const pushConfig = {
  get androidReady() {
    return Boolean(serviceAccount());
  },
  get iosReady() {
    return Boolean(read("APNS_KEY") && read("APNS_KEY_ID") && read("APNS_TEAM_ID"));
  },
  /**
   * The apps ask for alert permission only when this is "on". Turn it on after
   * the app builds that include the Firebase file are in the stores.
   */
  get registration() {
    return read("PUSH_REGISTRATION").toLowerCase() === "on";
  },
  /** Google accounts (besides the owner) allowed to send alerts, e.g. the church administrator. */
  get senderEmails() {
    return list("ALERT_SENDER_EMAILS");
  },
  get bundleId() {
    return read("APNS_BUNDLE_ID") || "org.wholelifechurch.lifeline";
  },
  get apnsHost() {
    return read("APNS_ENV").toLowerCase() === "sandbox"
      ? "https://api.sandbox.push.apple.com"
      : "https://api.push.apple.com";
  },
};

export const registerInput = z.discriminatedUnion("platform", [
  z.object({ platform: z.literal("ios"), token: z.string().regex(/^[0-9a-fA-F]{64,200}$/) }),
  z.object({ platform: z.literal("android"), token: z.string().regex(/^[\w:\-.]{100,255}$/) }),
]);
export const alertInput = z.object({
  title: z.string().trim().min(2, "Add a short title.").max(60, "Keep the title under 60 characters."),
  body: z.string().trim().min(2, "Add a message.").max(200, "Keep the message under 200 characters."),
});
export type Alert = z.infer<typeof alertInput>;

export async function saveDevice(db: any, churchId: number, input: z.infer<typeof registerInput>, now = new Date()) {
  const token = input.platform === "ios" ? input.token.toLowerCase() : input.token;
  await db
    .insert(pushDevices)
    .values({ churchId, token, platform: input.platform, createdAt: now, lastSeenAt: now })
    .onDuplicateKeyUpdate({ set: { lastSeenAt: now, churchId } });
}

export async function deviceCounts(db: any, churchId: number) {
  const rows = await db
    .select({ platform: pushDevices.platform, n: count() })
    .from(pushDevices)
    .where(eq(pushDevices.churchId, churchId))
    .groupBy(pushDevices.platform);
  const out = { ios: 0, android: 0 };
  for (const r of rows) out[r.platform as "ios" | "android"] = Number(r.n);
  return out;
}

export async function recentAlerts(db: any, churchId: number) {
  return db
    .select()
    .from(pushAlerts)
    .where(eq(pushAlerts.churchId, churchId))
    .orderBy(desc(pushAlerts.createdAt))
    .limit(10);
}

// ---------- Android (FCM HTTP v1) ----------
let fcmToken: { value: string; expires: number } | null = null;
async function fcmAccessToken(sa: ServiceAccount) {
  if (fcmToken && fcmToken.expires > Date.now() + 60_000) return fcmToken.value;
  const tokenUri = sa.token_uri || "https://oauth2.googleapis.com/token";
  const key = await importPKCS8(sa.private_key, "RS256");
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/firebase.messaging" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email)
    .setAudience(tokenUri)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(key);
  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!res.ok) throw new Error(`Google sign-in for alerts failed (${res.status}).`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  fcmToken = { value: json.access_token, expires: Date.now() + json.expires_in * 1000 };
  return fcmToken.value;
}

async function sendAndroid(tokens: string[], alert: Alert, link: string) {
  const sa = serviceAccount();
  if (!sa || !tokens.length) return { delivered: 0, failed: tokens.length, dead: [] as string[] };
  const access = await fcmAccessToken(sa);
  const url = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
  let delivered = 0;
  let failed = 0;
  const dead: string[] = [];
  await inBatches(tokens, 20, async token => {
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${access}`, "content-type": "application/json" },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: alert.title, body: alert.body },
          data: { link },
          android: { priority: "high", notification: { sound: "default" } },
        },
      }),
    });
    if (res.ok) return void delivered++;
    failed++;
    const text = await res.text().catch(() => "");
    if (res.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(text)) dead.push(token);
  });
  return { delivered, failed, dead };
}

// ---------- iPhone (APNs) ----------
let apnsJwt: { value: string; issued: number } | null = null;
async function apnsAuth() {
  if (apnsJwt && Date.now() - apnsJwt.issued < 40 * 60_000) return apnsJwt.value;
  const pem = read("APNS_KEY").replace(/\\n/g, "\n");
  const key = await importPKCS8(pem, "ES256");
  const value = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: read("APNS_KEY_ID") })
    .setIssuer(read("APNS_TEAM_ID"))
    .setIssuedAt()
    .sign(key);
  apnsJwt = { value, issued: Date.now() };
  return value;
}

async function sendIos(tokens: string[], alert: Alert, link: string) {
  if (!pushConfig.iosReady || !tokens.length) return { delivered: 0, failed: tokens.length, dead: [] as string[] };
  const auth = await apnsAuth();
  const client = http2.connect(pushConfig.apnsHost);
  let delivered = 0;
  let failed = 0;
  const dead: string[] = [];
  const payload = JSON.stringify({ aps: { alert: { title: alert.title, body: alert.body }, sound: "default" }, link });
  try {
    await inBatches(tokens, 20, token =>
      new Promise<void>(resolve => {
        const req = client.request({
          ":method": "POST",
          ":path": `/3/device/${token}`,
          authorization: `bearer ${auth}`,
          "apns-topic": pushConfig.bundleId,
          "apns-push-type": "alert",
          "apns-priority": "10",
          "content-type": "application/json",
        });
        let status = 0;
        let body = "";
        req.on("response", headers => (status = Number(headers[":status"])));
        req.on("data", chunk => (body += chunk));
        req.on("end", () => {
          if (status === 200) delivered++;
          else {
            failed++;
            if (status === 410 || /BadDeviceToken|Unregistered/.test(body)) dead.push(token);
          }
          resolve();
        });
        req.on("error", () => {
          failed++;
          resolve();
        });
        req.setTimeout(10_000, () => req.close());
        req.end(payload);
      })
    );
  } finally {
    client.close();
  }
  return { delivered, failed, dead };
}

async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

/** Sends one alert to every registered phone, logs it, and forgets phones that uninstalled. */
export async function sendAlert(db: any, churchId: number, alert: Alert, sentBy: string, link: string, now = new Date()) {
  const devices: { token: string; platform: "ios" | "android" }[] = await db
    .select({ token: pushDevices.token, platform: pushDevices.platform })
    .from(pushDevices)
    .where(eq(pushDevices.churchId, churchId));
  const android = await sendAndroid(devices.filter(d => d.platform === "android").map(d => d.token), alert, link);
  const ios = await sendIos(devices.filter(d => d.platform === "ios").map(d => d.token), alert, link);
  const dead = [...android.dead, ...ios.dead];
  if (dead.length)
    await db.delete(pushDevices).where(and(eq(pushDevices.churchId, churchId), inArray(pushDevices.token, dead)));
  const result = { delivered: android.delivered + ios.delivered, failed: android.failed + ios.failed };
  await db.insert(pushAlerts).values({ churchId, title: alert.title, body: alert.body, sentBy, ...result, createdAt: now });
  return result;
}
