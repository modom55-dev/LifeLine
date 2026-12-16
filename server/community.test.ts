import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { sampleBulletin, type Bulletin } from "@shared/bulletin";
import { eventKey, takesSignups } from "@shared/events";
import { churches, outboundMessages } from "../drizzle/schema";
import { devotionalDue, devotionalFromRows } from "./devotional";
import { cancelSignup, saveSignup, signupsByEvent } from "./eventSignups";
import { addPrayer, approvePrayer, listForLeaders, listWall, prayerInput, recordPrayer, removePrayer } from "./prayerWall";

const ev = (title: string, date: string, location = "105 Church Street, Totowa") => ({ id: "sheet-e1", title, date, time: "7:00 PM", location, description: "" });

describe("which events take sign-ups", () => {
  it("special in-person events only, until the day passes", () => {
    const today = "2026-12-16";
    expect(takesSignups(ev("Blue Christmas", "2026-12-23"), today)).toBe(true);
    expect(takesSignups(ev("Blue Christmas", today), today)).toBe(true);
    expect(takesSignups(ev("Blue Christmas", "2026-12-15"), today)).toBe(false);
    expect(takesSignups(ev("Bible Study", "2026-12-23"), today)).toBe(false);
    expect(takesSignups(ev("Morning Manna with Bishop Odom", "2026-12-17", "Facebook, Instagram & YouTube"), today)).toBe(false);
  });
  it("keeps the same key when the sheet renumbers events", () => {
    expect(eventKey({ ...ev("New Year's Eve Night", "2026-12-31"), id: "sheet-e9" } as any)).toBe("2026-12-31:new-year-s-eve-night");
  });
});

const tab = (over: Record<string, string> = {}, days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]) => [
  ["WLCC Weekly Devotional"],
  ["Week of", over.week ?? "2026-12-21"],
  ["Sermon title", "The Gift"],
  ["Scripture", "John 3:16 (KJV)"],
  ["Preacher", "Bishop Michael H. Odom, Sr."],
  ["Letter heading", "A Gift"],
  ["Letter line", "One."],
  ["Letter line", "Two."],
  ["Guest note", "Welcome."],
  ["DAYS"],
  ["Day", "Title", "Verse", "Reference", "Thought", "Pray", "Live it today", "Note"],
  ...days.map(d => [d, `${d} title`, "“For God so loved…”", "John 3:16 (KJV)", over.thought ?? "A **thought**.", "Lord.", "Do.", d === "Tuesday" ? "Today: Morning Manna" : ""]),
  ["ANNOUNCEMENTS"],
  ["Title", "Details"],
  ["Blue Christmas", "Line one\nLine two"],
  ["SCHEDULE"],
  ["When", "What"],
  ["Wed · 7:00 PM", "Blue Christmas"],
];
describe("devotional from the team sheet", () => {
  it("builds the app's format and works out the dates", () => {
    const d = devotionalFromRows(tab());
    expect(d.weekLabel).toBe("Week of December 21, 2026");
    expect(d.days.map(x => x.date)).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"]);
    expect(d.days[4].label).toBe("Friday · December 25");
    expect(d.days[0].verse).toBe('"For God so loved…"');
    expect(d.days[0].note).toBeUndefined();
    expect(d.letter.lines).toEqual(["One.", "Two."]);
    expect(d.announcements).toEqual([{ title: "Blue Christmas", lines: ["Line one", "Line two"] }]);
    expect(d.schedule).toEqual([{ when: "Wed · 7:00 PM", what: "Blue Christmas" }]);
  });
  it("accepts a date however the sheet formats it", () => {
    expect(devotionalFromRows(tab({ week: "12/21/2026" })).weekOf).toBe("2026-12-21");
    expect(devotionalFromRows(tab({ week: "December 21, 2026" })).weekOf).toBe("2026-12-21");
  });
  it("refuses anything incomplete, so members keep the last good one", () => {
    expect(() => devotionalFromRows([["WLCC Weekly Bulletin"]])).toThrow(/wasn't found/);
    expect(() => devotionalFromRows(tab({}, ["Monday", "Tuesday"]))).toThrow(/six days/);
    expect(() => devotionalFromRows(tab({ thought: "" }))).toThrow(/thought/);
    expect(() => devotionalFromRows(tab({ week: "2026-12-22" }))).toThrow(/Monday/);
  });
  it("is due from Sunday 8 PM", () => {
    expect(devotionalDue(new Date("2026-12-20T23:00:00Z"))).toBeNull(); // Sunday 6 PM
    expect(devotionalDue(new Date("2026-12-21T01:30:00Z"))).toBe("2026-12-21"); // Sunday 8:30 PM
    expect(devotionalDue(new Date("2026-12-21T15:00:00Z"))).toBe("2026-12-21"); // Monday
    expect(devotionalDue(new Date("2026-12-22T15:00:00Z"))).toBeNull();
  });
});

describe.skipIf(!process.env.DATABASE_URL)("prayer wall and sign-up storage", () => {
  const db = drizzle(process.env.DATABASE_URL!);
  let churchId = 0;
  const now = new Date("2026-12-16T15:00:00Z");
  beforeAll(async () => {
    const [r] = await db.insert(churches).values({ slug: `community-${Date.now()}`, name: "T", location: "T", serviceTime: "11" });
    churchId = r.insertId;
  });
  afterEach(() => vi.unstubAllEnvs());
  afterAll(async () => {
    await db.delete(churches).where(eq(churches.id, churchId));
  });
  const p = { displayName: "Grace", body: "Please pray for my surgery.", phone: "973-555-0100", audience: "wall" as const };

  it("needs approval, hides phone numbers, counts prayers, and expires", async () => {
    vi.stubEnv("ALERT_EMAILS", "wall@example.org");
    vi.stubEnv("ALERT_PHONES", "");
    const id = await recordPrayer(db, churchId, p, now);
    await addPrayer(db, churchId, id, now); // not showing yet: must not count
    expect(await listWall(db, churchId, now)).toHaveLength(0);
    const alerts = await db.select().from(outboundMessages).where(and(eq(outboundMessages.kind, "wall_alert"), eq(outboundMessages.recipient, "wall@example.org")));
    expect(alerts).toHaveLength(1);
    expect(alerts[0].body).not.toContain("surgery");
    await db.delete(outboundMessages).where(eq(outboundMessages.kind, "wall_alert"));
    await approvePrayer(db, churchId, id, now);
    await addPrayer(db, churchId, id, now);
    const [shown] = await listWall(db, churchId, now);
    expect(shown.prayCount).toBe(1);
    expect(JSON.stringify(shown)).not.toContain("0100");
    expect(await listWall(db, churchId, new Date(now.getTime() + 31 * 864e5))).toHaveLength(0);
    await removePrayer(db, churchId, id);
    expect(await listWall(db, churchId, now)).toHaveLength(0);
  });
  it("never puts a leaders-only request on the wall, even once marked prayed for", async () => {
    vi.stubEnv("ALERT_EMAILS", "");
    vi.stubEnv("ALERT_PHONES", "");
    const id = await recordPrayer(db, churchId, { ...p, audience: "leaders" }, now);
    await approvePrayer(db, churchId, id, now);
    expect(await listWall(db, churchId, now)).toHaveLength(0);
    expect((await listForLeaders(db, churchId)).some((r: any) => r.id === id)).toBe(true);
  });
  it("rejects an empty request", () => {
    expect(prayerInput.safeParse({ ...p, body: " " }).success).toBe(false);
  });
  it("signs up, changes, cancels, and refuses closed events", async () => {
    const event = ev("Blue Christmas", "2026-12-23");
    const bulletin = { ...sampleBulletin, events: [event] } as Bulletin;
    const input = { eventKey: eventKey(event), name: "Grace", phone: "", partySize: 3, note: "" };
    const first = await saveSignup(db, churchId, bulletin, input, now);
    await saveSignup(db, churchId, bulletin, { ...input, partySize: 5, token: first!.token }, now);
    await saveSignup(db, churchId, bulletin, { ...input, name: "James", partySize: 1 }, now);
    const [group] = await signupsByEvent(db, churchId, now);
    expect(group.people).toBe(6);
    expect(group.signups).toHaveLength(2);
    expect(JSON.stringify(group)).not.toContain("tokenHash");
    await cancelSignup(db, churchId, first!.token);
    expect((await signupsByEvent(db, churchId, now))[0].people).toBe(1);
    expect(await saveSignup(db, churchId, bulletin, { ...input, eventKey: "2026-12-23:made-up" }, now)).toBeNull();
    expect(await saveSignup(db, churchId, bulletin, input, new Date("2026-12-25T15:00:00Z"))).toBeNull();
  });
});
