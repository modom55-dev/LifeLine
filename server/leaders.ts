import { createHash } from "node:crypto";
import { and, eq, like } from "drizzle-orm";
import { z } from "zod";
import { appSettings } from "../drizzle/schema";

/**
 * Leaders the owner approved to use the leader pages (prayers, sign-ups, alerts, staff check-in).
 * They sign in with Google; only these exact, Google-verified addresses get in.
 */
type Db = any;
const prefix = (churchId: number) => `leader:${churchId}:`;
const keyFor = (churchId: number, email: string) =>
  `${prefix(churchId)}${createHash("sha256").update(email).digest("hex").slice(0, 32)}`;

export const leaderInput = z.object({ email: z.string().trim().toLowerCase().email("Enter an email address.").max(200) });

export async function listLeaders(db: Db, churchId: number): Promise<string[]> {
  const rows = await db.select({ value: appSettings.value }).from(appSettings).where(like(appSettings.name, `${prefix(churchId)}%`));
  return rows.map((r: { value: string }) => r.value).sort();
}
export async function isLeader(db: Db, churchId: number, email: string) {
  const [row] = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(and(eq(appSettings.name, keyFor(churchId, email)), eq(appSettings.value, email)))
    .limit(1);
  return Boolean(row);
}
export async function addLeader(db: Db, churchId: number, email: string) {
  await db
    .insert(appSettings)
    .values({ name: keyFor(churchId, email), value: email })
    .onDuplicateKeyUpdate({ set: { value: email } });
}
export async function removeLeader(db: Db, churchId: number, email: string) {
  await db.delete(appSettings).where(eq(appSettings.name, keyFor(churchId, email)));
}
