import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import type { CookieOptions } from "express";

const fixture = vi.hoisted(() => ({
  slug: `cc-checkin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
}));
vi.mock("@shared/bulletin", async importOriginal => {
  const actual = await importOriginal<typeof import("../shared/bulletin")>();
  return { ...actual, CHURCH_SLUG: fixture.slug };
});
import { churches, users } from "../drizzle/schema";
import { appRouter } from "./routers";
import { getDb } from "./db";
import { createContext, type TrpcContext } from "./_core/context";
import { sdk } from "./_core/sdk";
import { ENV } from "./_core/env";
import { COOKIE_NAME } from "../shared/const";
import { STAFF_COOKIE, distanceMeters } from "./checkin";

type CookieCall = { name: string; value?: string };
let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
let churchId: number;
const ownerOpenId = `${fixture.slug}-owner`;
let ownerSession: string;
let ip = 0;

async function request(options: { session?: string; cookie?: string } = {}) {
  const cookieCalls: CookieCall[] = [];
  const address = `198.51.100.${(ip++ % 250) + 1}`;
  const cookie = [options.session ? `${COOKIE_NAME}=${options.session}` : "", options.cookie ?? ""]
    .filter(Boolean)
    .join("; ");
  const req = {
    protocol: "https",
    path: "/api/trpc",
    ip: address,
    socket: { remoteAddress: address },
    headers: { "x-churchconnect": "1", ...(cookie ? { cookie } : {}) },
  } as TrpcContext["req"];
  const res = {
    cookie(name: string, value: string, _o: CookieOptions) {
      cookieCalls.push({ name, value });
    },
    clearCookie(name: string) {
      cookieCalls.push({ name });
    },
  } as TrpcContext["res"];
  const ctx = await createContext({ req, res, info: {} as never });
  return { caller: appRouter.createCaller(ctx), cookieCalls };
}

const church = { latitude: 40.9046, longitude: -74.2232 };

beforeAll(async () => {
  const connection = await getDb();
  if (!connection || !ENV.cookieSecret) throw new Error("Integration tests require MySQL and SESSION_SECRET.");
  db = connection;
  await db.insert(users).values({ openId: ownerOpenId, name: "Fixture owner", loginMethod: "google" });
  const [result] = await db.insert(churches).values({
    slug: fixture.slug,
    name: "Check-in fixture",
    location: "Test only",
    serviceTime: "11:00 AM",
    ownerOpenId,
    seedVersion: 1,
  });
  churchId = result.insertId;
  ownerSession = await sdk.createSessionToken(ownerOpenId, { name: "Fixture owner", expiresInMs: 1_800_000 });
}, 30_000);

afterAll(async () => {
  if (db && churchId) {
    await db.delete(churches).where(eq(churches.id, churchId));
    await db.delete(users).where(inArray(users.openId, [ownerOpenId]));
  }
});

describe.sequential("staff check-in", () => {
  let pin = "";
  let staffCookie = "";

  it("measures distance", () => {
    expect(distanceMeters(church, church)).toBe(0);
    expect(distanceMeters(church, { latitude: 40.9136, longitude: -74.2232 })).toBeGreaterThan(990);
  });

  it("only leaders can see the log or add people", async () => {
    const anon = await request();
    await expect(anon.caller.checkin.overview()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    const owner = await request({ session: ownerSession });
    const empty = await owner.caller.checkin.overview();
    expect(empty.staff).toEqual([]);
    expect(empty.site).toBeNull();
  });

  it("owner adds a paid volunteer and gets a 4-digit PIN once", async () => {
    const owner = await request({ session: ownerSession });
    const added = await owner.caller.checkin.addStaff({ name: "Test Volunteer", role: "paid_volunteer" });
    expect(added.pin).toMatch(/^\d{4}$/);
    pin = added.pin;
    await owner.caller.checkin.setSite({ ...church, radius: 150 });
    const view = await owner.caller.checkin.overview();
    expect(view.staff).toHaveLength(1);
    expect(JSON.stringify(view)).not.toContain("pinHash");
  });

  it("wrong PIN is refused; right PIN remembers the phone", async () => {
    const phone = await request();
    await expect(phone.caller.checkin.identify({ pin: pin === "0000" ? "1111" : "0000" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(await phone.caller.checkin.me()).toBeNull();
    const ok = await request();
    const me = await ok.caller.checkin.identify({ pin });
    expect(me.name).toBe("Test Volunteer");
    const set = ok.cookieCalls.find(c => c.name === STAFF_COOKIE);
    expect(set?.value).toBeTruthy();
    staffCookie = `${STAFF_COOKIE}=${set!.value}`;
  });

  it("check-in saves time and location; on-site vs. away", async () => {
    const anon = await request();
    await expect(anon.caller.checkin.punch({ kind: "in", ...church })).rejects.toMatchObject({ code: "UNAUTHORIZED" });

    const phone = await request({ cookie: staffCookie });
    const before = Date.now();
    const inside = await phone.caller.checkin.punch({ kind: "in", latitude: 40.9047, longitude: -74.2233, accuracy: 12 });
    expect(inside.onSite).toBe(true);
    expect(new Date(inside.createdAt).getTime()).toBeGreaterThanOrEqual(before - 5);

    const away = await phone.caller.checkin.punch({ kind: "out", latitude: 40.95, longitude: -74.2232, accuracy: 10 });
    expect(away.onSite).toBe(false);
    expect(away.distanceMeters).toBeGreaterThan(5000);

    const owner = await request({ session: ownerSession });
    const view = await owner.caller.checkin.overview();
    expect(view.checkins).toHaveLength(2);
    expect(view.checkins[0]).toMatchObject({ kind: "out", name: "Test Volunteer", onSite: false });
    expect(view.checkins[1]).toMatchObject({ kind: "in", latitude: "40.904700", onSite: true });
  });

  it("a new PIN or turning someone off signs the phone out", async () => {
    const owner = await request({ session: ownerSession });
    const id = (await owner.caller.checkin.overview()).staff[0].id;
    await owner.caller.checkin.resetPin({ id });
    const phone = await request({ cookie: staffCookie });
    expect(await phone.caller.checkin.me()).toBeNull();
    await expect(phone.caller.checkin.punch({ kind: "in", ...church })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
