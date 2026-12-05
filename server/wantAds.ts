import { and, count, desc, eq, gt, ne } from "drizzle-orm";
import { z } from "zod";
import { outboundMessages, wantAds } from "../drizzle/schema";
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
