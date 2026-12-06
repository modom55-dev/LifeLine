import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { churches, outboundMessages, wantAds } from "../drizzle/schema";
import {
  adInput,
  photoWithAd,
  withPhotos,
  approveAd,
  listAllAds,
  listLiveAds,
  pendingAdCount,
  recordAd,
  removeAd,
} from "./wantAds";

const base = {
  category: "job" as const,
  title: "Part-time office help",
  details: "Two mornings a week answering phones.",
  price: "",
  contactName: "Grace Thompson",
  contactEmail: "grace@example.org",
  contactPhone: "",
  tithePledge: false,
  rulesAgreed: true as const,
  disclaimerAgreed: true as const,
  photos: [] as string[],
};

describe("want ad input rules", () => {
  it("accepts a normal job ad", () => {
    expect(adInput.safeParse(base).success).toBe(true);
  });
  it("requires agreeing to the guidelines", () => {
    expect(adInput.safeParse({ ...base, rulesAgreed: false }).success).toBe(false);
  });
  it("requires agreeing to the disclaimer", () => {
    expect(adInput.safeParse({ ...base, disclaimerAgreed: false }).success).toBe(false);
  });
  it("accepts up to 3 JPEG photos and rejects other files", () => {
    const jpeg = "/9j/" + "A".repeat(100);
    expect(adInput.safeParse({ ...base, photos: [jpeg, jpeg, jpeg] }).success).toBe(true);
    expect(adInput.safeParse({ ...base, photos: [jpeg, jpeg, jpeg, jpeg] }).success).toBe(false);
    expect(adInput.safeParse({ ...base, photos: ["iVBORw0KGgo"] }).success).toBe(false);
  });
  it("needs an email or phone", () => {
    expect(adInput.safeParse({ ...base, contactEmail: "" }).success).toBe(false);
  });
  it("requires the 10% agreement for items for sale", () => {
    expect(adInput.safeParse({ ...base, category: "sale" }).success).toBe(false);
    expect(adInput.safeParse({ ...base, category: "sale", tithePledge: true }).success).toBe(true);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("want ads storage", () => {
  const db = drizzle(process.env.DATABASE_URL!);
  let churchId = 0;
  beforeAll(async () => {
    const [r] = await db.insert(churches).values({
      slug: `adtest-${Date.now()}`,
      name: "Ad Test",
      location: "Test",
      serviceTime: "11:00 AM",
    });
    churchId = r.insertId;
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await db.delete(wantAds).where(eq(wantAds.churchId, churchId));
    await db.delete(churches).where(eq(churches.id, churchId));
  });

  it("keeps new ads hidden until approved, alerts the team, then shows them for 30 days", async () => {
    vi.stubEnv("ALERT_EMAILS", "team@example.org");
    vi.stubEnv("ALERT_PHONES", "");
    const now = new Date("2026-12-05T17:00:00Z");
    const id = await recordAd(db, churchId, base, now);
    expect(await listLiveAds(db, churchId, now)).toHaveLength(0);
    expect(await pendingAdCount(db, churchId)).toBe(1);
    const alerts = await db
      .select()
      .from(outboundMessages)
      .where(and(eq(outboundMessages.kind, "ad_alert"), eq(outboundMessages.recipient, "team@example.org")));
    expect(alerts.some(a => a.body.includes("Part-time office help"))).toBe(true);
    await db.delete(outboundMessages).where(eq(outboundMessages.kind, "ad_alert"));

    await approveAd(db, churchId, id, now);
    const live = await listLiveAds(db, churchId, now);
    expect(live.map((a: any) => a.id)).toEqual([id]);
    expect(await pendingAdCount(db, churchId)).toBe(0);
    const in31Days = new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000);
    expect(await listLiveAds(db, churchId, in31Days)).toHaveLength(0);
  });

  it("stores photos with an ad and returns them in order", async () => {
    vi.stubEnv("ALERT_EMAILS", "");
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
    const id = await recordAd(db, churchId, { ...base, photos: [jpeg, jpeg] });
    const [ad] = await withPhotos(db, [{ id }]);
    expect(ad.photoIds).toHaveLength(2);
    const p = await photoWithAd(db, ad.photoIds[0]);
    expect(p?.status).toBe("pending");
    expect(Buffer.compare(p!.data, Buffer.from(jpeg, "base64"))).toBe(0);
  });

  it("takes an ad down when removed", async () => {
    vi.stubEnv("ALERT_EMAILS", "");
    const id = await recordAd(db, churchId, { ...base, category: "sale", tithePledge: true });
    await approveAd(db, churchId, id);
    await removeAd(db, churchId, id);
    const all = await listAllAds(db, churchId);
    expect(all.some((a: any) => a.id === id)).toBe(false);
    expect((await listLiveAds(db, churchId)).some((a: any) => a.id === id)).toBe(false);
  });
});
