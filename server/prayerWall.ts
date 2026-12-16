import { and, count, desc, eq, gt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { outboundMessages, prayerWall } from "../drizzle/schema";
import { ENV } from "./_core/env";
import { messagingConfig } from "./messaging";

export const WALL_DAYS = 30;

export const prayerInput = z.object({
  displayName: z.string().trim().max(80),
  body: z.string().trim().min(5, "Please share a little more so we know how to pray.").max(1000),
  phone: z
    .string()
    .trim()
    .max(40)
    .refine(v => !v || /^[+()\d\s.-]{7,40}$/.test(v), "Enter a phone number, or leave it blank."),
  audience: z.enum(["wall", "leaders"]),
  // Honeypot: real people never see or fill this field.
  website: z.string().max(200).optional(),
});
export type PrayerInput = z.infer<typeof prayerInput>;

/** Saves the request and alerts the team. The alert leaves out the request itself, since texts can be seen by others. */
export async function recordPrayer(db: any, churchId: number, p: PrayerInput, now = new Date()) {
  const [result] = await db.insert(prayerWall).values({
    churchId,
    displayName: p.displayName || null,
    body: p.body,
    phone: p.phone || null,
    audience: p.audience,
    createdAt: now,
  });
  const link = ENV.appUrl ? `${ENV.appUrl}/wall` : "LifeLine → Prayer Wall";
  const subject =
    p.audience === "wall" ? "New prayer request to approve" : "New private prayer request (leaders only)";
  const text =
    p.audience === "wall"
      ? `LifeLine: A new prayer request is waiting for approval before it shows on the Prayer Wall. ${link}`
      : `LifeLine: A new private prayer request came in for church leaders. ${link}`;
  const queue: (typeof outboundMessages.$inferInsert)[] = [
    ...messagingConfig.alertEmails.map(recipient => ({ channel: "email" as const, recipient, subject })),
    ...messagingConfig.alertPhones.map(recipient => ({ channel: "sms" as const, recipient })),
  ].map(m => ({ ...m, kind: "wall_alert", body: text, sendAfter: now, createdAt: now }));
  if (queue.length) await db.insert(outboundMessages).values(queue);
  return result.insertId as number;
}

const onWall = (churchId: number, now: Date) =>
  and(
    eq(prayerWall.churchId, churchId),
    eq(prayerWall.audience, "wall"),
    eq(prayerWall.status, "approved"),
    gt(prayerWall.expiresAt, now)
  );

/** What members see. Phone numbers never leave the leaders' page. */
export async function listWall(db: any, churchId: number, now = new Date()) {
  return db
    .select({
      id: prayerWall.id,
      displayName: prayerWall.displayName,
      body: prayerWall.body,
      prayCount: prayerWall.prayCount,
      approvedAt: prayerWall.approvedAt,
    })
    .from(prayerWall)
    .where(onWall(churchId, now))
    .orderBy(desc(prayerWall.approvedAt))
    .limit(60);
}

/** One tap of "I'm praying". Only counts for requests that are showing. */
export async function addPrayer(db: any, churchId: number, id: number, now = new Date()) {
  await db
    .update(prayerWall)
    .set({ prayCount: sql`${prayerWall.prayCount} + 1` })
    .where(and(eq(prayerWall.id, id), onWall(churchId, now)));
}

export async function listForLeaders(db: any, churchId: number) {
  return db
    .select()
    .from(prayerWall)
    .where(and(eq(prayerWall.churchId, churchId), ne(prayerWall.status, "removed")))
    .orderBy(desc(prayerWall.createdAt))
    .limit(200);
}

export async function waitingCount(db: any, churchId: number) {
  const [row] = await db
    .select({ n: count() })
    .from(prayerWall)
    .where(and(eq(prayerWall.churchId, churchId), eq(prayerWall.status, "pending")));
  return Number(row?.n ?? 0);
}

/** Approve for the wall, or (for leaders-only requests) mark as prayed for. Leaders-only requests never reach the wall. */
export async function approvePrayer(db: any, churchId: number, id: number, now = new Date()) {
  await db
    .update(prayerWall)
    .set({
      status: "approved",
      approvedAt: now,
      expiresAt: new Date(now.getTime() + WALL_DAYS * 24 * 60 * 60 * 1000),
    })
    .where(and(eq(prayerWall.id, id), eq(prayerWall.churchId, churchId)));
}

export async function removePrayer(db: any, churchId: number, id: number) {
  await db
    .update(prayerWall)
    .set({ status: "removed" })
    .where(and(eq(prayerWall.id, id), eq(prayerWall.churchId, churchId)));
}
