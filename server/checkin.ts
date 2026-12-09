import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { appSettings, staffCheckins, staffMembers } from "../drizzle/schema";
import { ENV } from "./_core/env";

/**
 * Staff check-in for leaders and paid volunteers.
 * Each person gets a 4-digit PIN. The first time on a phone they type it; after that
 * the phone remembers them, so checking in is one tap. Every check-in records the
 * server's time and the phone's location, compared with the church's saved spot.
 */
export const STAFF_COOKIE = "ll_staff";
export const STAFF_COOKIE_MS = 365 * 24 * 60 * 60 * 1000;
export const DEFAULT_RADIUS_METERS = 150;
export const STAFF_ROLES = ["leader", "paid_volunteer"] as const;
export const ROLE_LABELS: Record<(typeof STAFF_ROLES)[number], string> = {
  leader: "Leader",
  paid_volunteer: "Paid volunteer",
};

type Db = any;

export const hashPin = (churchId: number, pin: string) =>
  createHash("sha256").update(`staff-pin:${churchId}:${pin}`).digest("hex");

const sign = (staffId: number, pinHash: string) =>
  createHmac("sha256", ENV.cookieSecret || "lifeline-staff")
    .update(`${staffId}:${pinHash}`)
    .digest("hex");

/** Cookie value that lets this phone check in without retyping the PIN. A new PIN signs it out. */
export const deviceToken = (staffId: number, pinHash: string) => `${staffId}.${sign(staffId, pinHash)}`;

export async function staffFromToken(db: Db, churchId: number, token: string | undefined | null) {
  const match = /^(\d{1,10})\.([a-f0-9]{64})$/.exec(token ?? "");
  if (!match) return null;
  const [person] = await db
    .select()
    .from(staffMembers)
    .where(and(eq(staffMembers.id, Number(match[1])), eq(staffMembers.churchId, churchId)))
    .limit(1);
  if (!person || !person.active) return null;
  const expected = Buffer.from(sign(person.id, person.pinHash));
  const given = Buffer.from(match[2]);
  return expected.length === given.length && timingSafeEqual(expected, given) ? person : null;
}

export async function staffFromPin(db: Db, churchId: number, pin: string) {
  const [person] = await db
    .select()
    .from(staffMembers)
    .where(
      and(
        eq(staffMembers.churchId, churchId),
        eq(staffMembers.pinHash, hashPin(churchId, pin)),
        eq(staffMembers.active, true)
      )
    )
    .limit(1);
  return person ?? null;
}

/** A PIN no one else at the church is using (active or not). */
export async function newPin(db: Db, churchId: number) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const pin = String(randomInt(1000, 10000));
    const [taken] = await db
      .select({ id: staffMembers.id })
      .from(staffMembers)
      .where(and(eq(staffMembers.churchId, churchId), eq(staffMembers.pinHash, hashPin(churchId, pin))))
      .limit(1);
    if (!taken) return pin;
  }
  throw new Error("Could not find an unused PIN.");
}

// ---- Church location ----

export type Site = { latitude: number; longitude: number; radius: number };
const siteKey = (churchId: number) => `checkinSite:${churchId}`;

export async function getSite(db: Db, churchId: number): Promise<Site | null> {
  const [row] = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.name, siteKey(churchId)))
    .limit(1);
  if (!row) return null;
  try {
    const site = JSON.parse(row.value);
    return typeof site.latitude === "number" && typeof site.longitude === "number" ? site : null;
  } catch {
    return null;
  }
}

export async function saveSite(db: Db, churchId: number, site: Site) {
  const value = JSON.stringify(site);
  await db
    .insert(appSettings)
    .values({ name: siteKey(churchId), value })
    .onDuplicateKeyUpdate({ set: { value } });
}

/** Straight-line distance in meters between two points on Earth. */
export function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(h)));
}

// ---- Inputs ----

export const pinInput = z.object({ pin: z.string().regex(/^\d{4}$/, "Enter your 4-digit PIN.") });
export const location = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100000).optional(),
});
export const punchInput = location.extend({ kind: z.enum(["in", "out"]) });
export const staffInput = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(120),
  role: z.enum(STAFF_ROLES),
});
export const siteInput = location.extend({ radius: z.number().int().min(25).max(2000).optional() });

// ---- Records ----

export async function lastPunch(db: Db, staffId: number) {
  const [row] = await db
    .select({ kind: staffCheckins.kind, createdAt: staffCheckins.createdAt, onSite: staffCheckins.onSite })
    .from(staffCheckins)
    .where(eq(staffCheckins.staffId, staffId))
    .orderBy(desc(staffCheckins.createdAt), desc(staffCheckins.id))
    .limit(1);
  return row ?? null;
}

export async function recordPunch(
  db: Db,
  churchId: number,
  staffId: number,
  input: z.infer<typeof punchInput>
) {
  const site = await getSite(db, churchId);
  const distance = site ? distanceMeters(site, input) : null;
  // Phone GPS can be off indoors, so give the reading's own margin of error the benefit of the doubt.
  const slack = Math.min(Math.round(input.accuracy ?? 0), 200);
  const onSite = site && distance !== null ? distance <= site.radius + slack : null;
  const createdAt = new Date();
  await db.insert(staffCheckins).values({
    churchId,
    staffId,
    kind: input.kind,
    latitude: input.latitude.toFixed(6),
    longitude: input.longitude.toFixed(6),
    accuracyMeters: input.accuracy === undefined ? null : Math.round(input.accuracy),
    distanceMeters: distance,
    onSite,
    createdAt,
  });
  return { kind: input.kind, createdAt, distanceMeters: distance, onSite, siteSet: Boolean(site) };
}

export async function listStaff(db: Db, churchId: number) {
  const people = await db
    .select({
      id: staffMembers.id,
      name: staffMembers.name,
      role: staffMembers.role,
      active: staffMembers.active,
    })
    .from(staffMembers)
    .where(eq(staffMembers.churchId, churchId))
    .orderBy(staffMembers.name);
  return Promise.all(people.map(async (p: any) => ({ ...p, last: await lastPunch(db, p.id) })));
}

export async function recentCheckins(db: Db, churchId: number, days: number) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({
      id: staffCheckins.id,
      staffId: staffCheckins.staffId,
      kind: staffCheckins.kind,
      latitude: staffCheckins.latitude,
      longitude: staffCheckins.longitude,
      accuracyMeters: staffCheckins.accuracyMeters,
      distanceMeters: staffCheckins.distanceMeters,
      onSite: staffCheckins.onSite,
      createdAt: staffCheckins.createdAt,
      name: staffMembers.name,
      role: staffMembers.role,
    })
    .from(staffCheckins)
    .innerJoin(staffMembers, eq(staffMembers.id, staffCheckins.staffId))
    .where(and(eq(staffCheckins.churchId, churchId), gte(staffCheckins.createdAt, since)))
    .orderBy(desc(staffCheckins.createdAt), desc(staffCheckins.id))
    .limit(2000);
  return rows;
}
