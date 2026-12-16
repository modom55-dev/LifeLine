import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { churches, outboundMessages } from "../drizzle/schema";
import { setChurchTextNumber, setTextsApproved } from "./messaging";
import * as s from "./serving";

const sheet = [
  ["WLCC Monthly Serving Schedule: January 2027"],
  ["Team leads: type names."],
  ["Team", "Spot", "Sun Jan 3", "Wed Jan 6", "Sun Jan 10"],
  ["Guest services", "Greeter", "", "", "Ruth Green"],
  ["Nurses", "Nurse on duty", "", "—", "Dorcas Hill (RN)"],
  ["Security", "Security 1", "", "Eli Stone", ""],
  ["Sound / AV", "Video / livestream", "", "Josh Reed, Amos Bell, Jr.", ""],
  ["", "Setup", "", "Joshua Reed", "No one yet"],
];
describe("reading the schedule", () => {
  it("finds who serves on a date", () => {
    expect(s.servingOn(sheet, "2027-01-06")).toEqual([
      { name: "Eli Stone", spot: "Security 1" },
      { name: "Josh Reed", spot: "Video / livestream" },
      { name: "Amos Bell, Jr.", spot: "Video / livestream" },
      { name: "Joshua Reed", spot: "Setup" },
    ]);
    expect(s.servingOn(sheet, "2027-01-10").map(x => x.name)).toEqual(["Ruth Green", "Dorcas Hill (RN)"]);
  });
  it("refuses the wrong month or a missing date", () => {
    expect(() => s.servingOn(sheet, "2027-02-03")).toThrow(/no tab for February 2027/);
    expect(() => s.servingOn(sheet, "2027-01-13")).toThrow(/no column for Wed Jan 13/);
  });
  it("joins nicknames and writes a plain-character text", () => {
    const week = s.servingWeek([{ date: "2027-01-06", people: s.servingOn(sheet, "2027-01-06") }]);
    expect(week.map(w => w.name)).toEqual(["Amos Bell, Jr.", "Eli Stone", "Josh Reed"]);
    const text = s.reminderText("Josh Reed", week[2].assignments);
    expect(text).toContain("Blessings, Josh!");
    expect(text).toContain("Wed Jan 6: Video / livestream, Setup (arrive by 6:30 PM)");
    expect(text).toContain("Please don't reply to this number. Message your team leader in the LifeLine app.");
    expect(text).toContain("Reply STOP");
    expect(text).toMatch(/^[\x20-\x7E\n]+$/);
  });
  it("accepts only real cell numbers", () => {
    expect(s.toE164("(973) 555-0100")).toBe("+19735550100");
    expect(s.toE164("1-973-555-0100")).toBe("+19735550100");
    expect(s.toE164("555-0100")).toBeNull();
    expect(s.joinInput.safeParse({ name: "Ruth Green", phone: "9735550100", news: false, serving: false }).success).toBe(false);
    expect(s.joinInput.safeParse({ name: "Ruth Green", phone: "9735550100", news: true, serving: false }).success).toBe(true);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("serving texts", () => {
  const db = drizzle(process.env.DATABASE_URL!);
  let c = 0;
  const phones = ["+19735550101", "+19735550102", "+12015550199", "serving-lead@example.com"];
  const monday = new Date("2027-01-04T14:30:00Z"); // 9:30 AM
  const load = async () => s.servingWeek(["2027-01-06", "2027-01-10"].map(date => ({ date, people: s.servingOn(sheet, date) })));
  const mail = () => db.select().from(outboundMessages).where(inArray(outboundMessages.recipient, phones));
  beforeAll(async () => {
    c = (await db.insert(churches).values({ slug: `serving-${Date.now()}`, name: "T", location: "T", serviceTime: "11" }))[0].insertId;
    await db.delete(outboundMessages).where(inArray(outboundMessages.recipient, phones));
  });
  afterEach(() => vi.unstubAllEnvs());
  afterAll(async () => {
    await setChurchTextNumber(db, "");
    await db.delete(outboundMessages).where(inArray(outboundMessages.recipient, phones));
    await db.delete(churches).where(eq(churches.id, c));
  });

  it("signs people up without letting anyone change another person's number", async () => {
    expect(await s.join(db, c, { name: "Eli Stone", phone: phones[0], news: false, serving: true })).toBe(true);
    expect(await s.join(db, c, { name: "eli stone", phone: phones[1], news: false, serving: true })).toBe(false);
    await s.saveContact(db, c, { name: "Ruth Brown", phone: phones[1], alsoListedAs: "Ruth Green", news: false, serving: true });
    expect((await s.listContacts(db, c)).map(x => [x.name, x.agreedHow])).toEqual([["Eli Stone", "web"], ["Ruth Brown", "in_person"]]);
    expect(await mail()).toEqual([]); // no church number yet, so no welcome text
  });
  it("sends only on Monday morning, only when on, and only once", async () => {
    vi.stubEnv("ALERT_EMAILS", phones[3]);
    expect(await s.sendServingReminders(db, c, monday, load)).toBe("off");
    await s.setReminders(db, c, true);
    await setChurchTextNumber(db, "");
    expect(await s.sendServingReminders(db, c, monday, load)).toBe("off"); // never from the prayer line
    await setChurchTextNumber(db, "+18445550100");
    await setTextsApproved(db, true);
    expect(await s.sendServingReminders(db, c, new Date("2027-01-04T13:30:00Z"), load)).toBe("skipped");
    expect(await s.sendServingReminders(db, c, new Date("2027-01-05T15:00:00Z"), load)).toBe("skipped");
    expect(await mail()).toEqual([]);
    expect(await s.sendServingReminders(db, c, monday, load)).toBe("sent");
    expect(await s.sendServingReminders(db, c, monday, load)).toBe("done");
    const sent = await mail();
    expect(sent.filter(m => m.channel === "sms").map(m => m.recipient).sort()).toEqual(phones.slice(0, 2));
    const summary = sent.find(m => m.channel === "email")!;
    expect(summary.subject).toBe("Serving reminders: 2 texted, 3 not signed up");
    expect(summary.body).toContain("Amos Bell, Jr.");
    expect(summary.body).not.toContain("973");
  });
  it("warns the leaders once if the schedule can't be read by noon", async () => {
    vi.stubEnv("ALERT_EMAILS", phones[3]);
    const broken = async () => { throw new Error("The serving schedule has no tab for January 2027."); };
    const next = (h: number) => new Date(`2027-01-11T${h + 5}:10:00Z`);
    for (const h of [9, 12, 13]) await expect(s.sendServingReminders(db, c, next(h), broken)).rejects.toThrow(/no tab/);
    expect((await mail()).filter(m => m.subject?.includes("NOT gone out"))).toHaveLength(1);
  });
});
