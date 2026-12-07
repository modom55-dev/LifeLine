import { and, asc, count, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { adPhotos, outboundMessages, wantAds } from "../drizzle/schema";
import { ENV } from "./_core/env";
import { messagingConfig } from "./messaging";

/** What members see as the section name. Change here to rename it everywhere on the server. */
export const WANT_ADS_LABEL = "Want Ads";
export const AD_DAYS = 30;
export const TITHE_PERCENT = 10;

/** What can't be posted. Shown on the form and in the owner's review page. */
export const AD_RULES = [
  "Nothing violent: no weapons, ammunition or anything meant to harm.",
  "Nothing sexual or adult.",
  "No alcohol, tobacco, vapes, marijuana or drugs.",
  "Nothing illegal, stolen or counterfeit.",
  "No gambling, get-rich-quick or pyramid schemes.",
  "Nothing hateful, crude or disrespectful.",
] as const;

/** Shown on every Want Ads page and agreed to before posting. */
export const AD_DISCLAIMER =
  "Want Ads is a free community board for WholeLife members. Ads are posted by individuals, not by WholeLife Community Church. WholeLife does not sell, inspect, guarantee, or take part in any item, service, job, or transaction listed here, and is not responsible for any loss, injury, or dispute that results. Buyers and sellers deal directly with each other and at their own risk. Meet in a public place, never send money before you see an item, and report anything suspicious to the church office.";

export const MAX_PHOTOS = 3;
/** Base64 length cap per photo (about 600 KB of image). The app shrinks photos well below this. */
const MAX_PHOTO_BASE64 = 820_000;
const photo = z
  .string()
  .max(MAX_PHOTO_BASE64, "One of the photos is too large. Please try a different photo.")
  .refine(v => /^\/9j\//.test(v), "Photos must be pictures from your phone or computer (JPEG).");

export const AD_CATEGORIES = ["job", "looking", "sale", "service"] as const;
export type AdCategory = (typeof AD_CATEGORIES)[number];
export const CATEGORY_LABELS: Record<AdCategory, string> = {
  job: "Jobs & positions",
  looking: "Looking for",
  sale: "For sale",
  service: "Services",
};

const phone = z
  .string()
  .trim()
  .max(40)
  .refine(v => !v || /^[+()\d\s.-]{7,40}$/.test(v), "Enter a phone number, or leave it blank.");

export const adInput = z
  .object({
    category: z.enum(AD_CATEGORIES),
    title: z.string().trim().min(3, "Give your ad a short title.").max(120),
    details: z.string().trim().min(10, "Tell people a little more (at least a sentence).").max(1500),
    price: z.string().trim().max(40),
    contactName: z.string().trim().min(1, "Please tell us your name.").max(120),
    contactEmail: z.union([z.literal(""), z.string().trim().email("Enter a valid email.").max(254)]),
    contactPhone: phone,
    tithePledge: z.boolean(),
    rulesAgreed: z.literal(true, { message: "Please agree to the Want Ads guidelines." }),
    disclaimerAgreed: z.literal(true, {
      message: "Please confirm you understand that WholeLife is not part of any transaction.",
    }),
    photos: z.array(photo).max(MAX_PHOTOS, `You can add up to ${MAX_PHOTOS} photos.`).default([]),
    // Honeypot: real people never see or fill this field.
    website: z.string().max(200).optional(),
  })
  .refine(v => v.contactEmail || v.contactPhone, {
    message: "Please share an email or phone number so people can reach you.",
    path: ["contactEmail"],
  })
  .refine(v => v.category !== "sale" || v.tithePledge, {
    message: `Items for sale ask you to give ${TITHE_PERCENT}% of the sale to WholeLife. Please check the box to agree.`,
    path: ["tithePledge"],
  });
export type AdInput = z.infer<typeof adInput>;

function alertText(ad: AdInput, id: number) {
  const link = ENV.appUrl ? `${ENV.appUrl}/admin/ads` : "LifeLine → Want Ads";
  const kind = CATEGORY_LABELS[ad.category];
  return {
    subject: `New ${WANT_ADS_LABEL} post to approve: ${ad.title}`,
    email: [
      `A member posted to ${WANT_ADS_LABEL} on LifeLine (#${id}). It won't show until you approve it.`,
      "",
      `Type: ${kind}`,
      `Title: ${ad.title}`,
      ad.price ? `Price: ${ad.price}` : "",
      `Posted by: ${ad.contactName}`,
      `Email: ${ad.contactEmail || "not given"}`,
      `Phone: ${ad.contactPhone || "not given"}`,
      ad.category === "sale" ? `Agreed to give ${TITHE_PERCENT}% of the sale: Yes` : "",
      "",
      ad.details,
      "",
      ad.photos?.length ? `Photos: ${ad.photos.length} (view them on the approval page)` : "",
      `Approve or remove it: ${link}`,
    ]
      .filter(line => line !== "")
      .join("\n"),
    sms: `LifeLine: New ${WANT_ADS_LABEL} post to approve (${kind}): "${ad.title}" from ${ad.contactName}. ${link}`,
  };
}

/** Saves a pending ad and alerts the team so it can be approved. */
export async function recordAd(db: any, churchId: number, ad: AdInput, now = new Date()) {
  const [result] = await db.insert(wantAds).values({
    churchId,
    category: ad.category,
    title: ad.title,
    details: ad.details,
    price: ad.price || null,
    contactName: ad.contactName,
    contactEmail: ad.contactEmail || null,
    contactPhone: ad.contactPhone || null,
    tithePledge: ad.category === "sale" ? ad.tithePledge : false,
    status: "pending",
    createdAt: now,
  });
  const adId: number = result.insertId;
  if (ad.photos?.length)
    await db.insert(adPhotos).values(
      ad.photos.map((b64, position) => ({
        adId,
        position,
        data: Buffer.from(b64, "base64"),
        createdAt: now,
      }))
    );
  const alert = alertText(ad, adId);
  const queue: (typeof outboundMessages.$inferInsert)[] = [];
  for (const to of messagingConfig.alertEmails)
    queue.push({ channel: "email", kind: "ad_alert", recipient: to, subject: alert.subject, body: alert.email, sendAfter: now, createdAt: now });
  for (const to of messagingConfig.alertPhones)
    queue.push({ channel: "sms", kind: "ad_alert", recipient: to, body: alert.sms, sendAfter: now, createdAt: now });
  if (queue.length) await db.insert(outboundMessages).values(queue);
  return adId;
}

const publicColumns = {
  id: wantAds.id,
  category: wantAds.category,
  title: wantAds.title,
  details: wantAds.details,
  price: wantAds.price,
  contactName: wantAds.contactName,
  contactEmail: wantAds.contactEmail,
  contactPhone: wantAds.contactPhone,
  approvedAt: wantAds.approvedAt,
  expiresAt: wantAds.expiresAt,
};

/** Approved, unexpired ads members can see. */
export async function listLiveAds(db: any, churchId: number, now = new Date()) {
  return db
    .select(publicColumns)
    .from(wantAds)
    .where(
      and(eq(wantAds.churchId, churchId), eq(wantAds.status, "approved"), gt(wantAds.expiresAt, now))
    )
    .orderBy(desc(wantAds.approvedAt))
    .limit(100);
}

/** Everything except removed ads, newest first, for the owner. */
export async function listAllAds(db: any, churchId: number) {
  return db
    .select()
    .from(wantAds)
    .where(and(eq(wantAds.churchId, churchId), ne(wantAds.status, "removed")))
    .orderBy(desc(wantAds.createdAt))
    .limit(200);
}

export async function pendingAdCount(db: any, churchId: number) {
  const [row] = await db
    .select({ n: count() })
    .from(wantAds)
    .where(and(eq(wantAds.churchId, churchId), eq(wantAds.status, "pending")));
  return Number(row?.n ?? 0);
}

export async function approveAd(db: any, churchId: number, id: number, now = new Date()) {
  await db
    .update(wantAds)
    .set({
      status: "approved",
      approvedAt: now,
      expiresAt: new Date(now.getTime() + AD_DAYS * 24 * 60 * 60 * 1000),
    })
    .where(and(eq(wantAds.id, id), eq(wantAds.churchId, churchId)));
}

export async function removeAd(db: any, churchId: number, id: number) {
  await db
    .update(wantAds)
    .set({ status: "removed" })
    .where(and(eq(wantAds.id, id), eq(wantAds.churchId, churchId)));
}

export const REPORT_REASONS = [
  "Breaks the Want Ads guidelines",
  "Looks like a scam",
  "Offensive or inappropriate",
  "Something else",
] as const;
export const reportInput = z.object({
  id: z.number().int().positive(),
  reason: z.enum(REPORT_REASONS),
  note: z.string().trim().max(500).default(""),
});

/**
 * A member flags a live ad. The ad stays up until the owner decides, but the
 * team is alerted right away by email and text with a link to review it.
 * Returns false when the ad is not live (already removed or expired).
 */
export async function reportAd(
  db: any,
  churchId: number,
  input: z.infer<typeof reportInput>,
  now = new Date()
) {
  const [ad] = await db
    .select({ id: wantAds.id, title: wantAds.title, contactName: wantAds.contactName })
    .from(wantAds)
    .where(
      and(
        eq(wantAds.id, input.id),
        eq(wantAds.churchId, churchId),
        eq(wantAds.status, "approved"),
        gt(wantAds.expiresAt, now)
      )
    )
    .limit(1);
  if (!ad) return false;
  await db
    .update(wantAds)
    .set({ reportedAt: now, reportCount: sql`${wantAds.reportCount} + 1` })
    .where(eq(wantAds.id, ad.id));
  const link = ENV.appUrl ? `${ENV.appUrl}/admin/ads` : "LifeLine → Want Ads";
  const subject = `${WANT_ADS_LABEL} report: ${ad.title}`;
  const email = [
    `A member reported a ${WANT_ADS_LABEL} post on LifeLine (#${ad.id}). It is still showing until you decide.`,
    "",
    `Ad: ${ad.title} (posted by ${ad.contactName})`,
    `Reason: ${input.reason}`,
    input.note ? `Note: ${input.note}` : "",
    "",
    `Keep it or remove it: ${link}`,
  ]
    .filter(line => line !== "")
    .join("\n");
  const text = `LifeLine: A ${WANT_ADS_LABEL} post was reported (${input.reason}): "${ad.title}". ${link}`;
  const queue: (typeof outboundMessages.$inferInsert)[] = [];
  for (const to of messagingConfig.alertEmails)
    queue.push({ channel: "email", kind: "ad_report", recipient: to, subject, body: email, sendAfter: now, createdAt: now });
  for (const to of messagingConfig.alertPhones)
    queue.push({ channel: "sms", kind: "ad_report", recipient: to, body: text, sendAfter: now, createdAt: now });
  if (queue.length) await db.insert(outboundMessages).values(queue);
  return true;
}

/** Owner reviewed a reported ad and decided to keep it. */
export async function clearAdReport(db: any, churchId: number, id: number) {
  await db
    .update(wantAds)
    .set({ reportedAt: null })
    .where(and(eq(wantAds.id, id), eq(wantAds.churchId, churchId)));
}

/** Photo ids for each ad, in order, so pages can show them. */
export async function photoIdsFor(db: any, adIds: number[]) {
  const map = new Map<number, number[]>();
  if (!adIds.length) return map;
  const rows = await db
    .select({ id: adPhotos.id, adId: adPhotos.adId })
    .from(adPhotos)
    .where(inArray(adPhotos.adId, adIds))
    .orderBy(asc(adPhotos.adId), asc(adPhotos.position));
  for (const r of rows) map.set(r.adId, [...(map.get(r.adId) ?? []), r.id]);
  return map;
}

export async function withPhotos<T extends { id: number }>(db: any, ads: T[]) {
  const map = await photoIdsFor(db, ads.map(a => a.id));
  return ads.map(a => ({ ...a, photoIds: map.get(a.id) ?? [] }));
}

/** One photo with the status of its ad, for the photo route's access check. */
export async function photoWithAd(db: any, photoId: number) {
  const [row] = await db
    .select({
      data: adPhotos.data,
      churchId: wantAds.churchId,
      status: wantAds.status,
      expiresAt: wantAds.expiresAt,
    })
    .from(adPhotos)
    .innerJoin(wantAds, eq(adPhotos.adId, wantAds.id))
    .where(eq(adPhotos.id, photoId))
    .limit(1);
  return row ?? null;
}
