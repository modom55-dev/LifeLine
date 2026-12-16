import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { appSettings, churches, outboundMessages, prayerMessages } from "../drizzle/schema";
import { setChurchTextNumber, setPrayerLineNewMenu, setTextsApproved } from "./messaging";
import { listenToken, messageFromToken, officeOpen, setDeskPerson } from "./phoneMenu";
import { registerPrayerLineRoutes } from "./prayerLine";

describe("phone menu basics", () => {
  it("rings the office only from 9 AM to 7 PM church time", () => {
    expect(["13:59", "14:00", "23:59"].map(t => officeOpen(new Date(`2026-12-16T${t}:00Z`)))).toEqual([false, true, true]);
    expect(officeOpen(new Date("2026-12-17T00:00:00Z"))).toBe(false);
  });
  it("makes listening links that can't be changed and that expire", () => {
    const now = Date.UTC(2026, 11, 16);
    const t = listenToken(7, now);
    expect(messageFromToken(t, now)).toBe(7);
    expect(messageFromToken(t.replace(/^7/, "8"), now)).toBeNull();
    expect(messageFromToken(t, now + 20 * 86400000)).toBeNull();
    expect(messageFromToken("junk", now)).toBeNull();
  });
});

describe.skipIf(!process.env.DATABASE_URL)("calls", () => {
  const db = drizzle(process.env.DATABASE_URL!);
  const MAIN = "+18335550170", PRAY = "+18666557729", elder = "+12015550141", office = "+12015550142", mail = "phone-test@example.com";
  let c = 0, url = "", close = () => {};
  const call = async (path: string, p: Record<string, string>) => {
    const full = url + path;
    const sig = crypto.createHmac("sha1", "tok").update(Object.keys(p).sort().reduce((a, k) => a + k + p[k], full)).digest("base64");
    const r = await fetch(full, { method: "POST", headers: { "X-Twilio-Signature": sig, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(p) });
    const text = await r.text();
    if (path.endsWith("/recording")) await new Promise(done => setTimeout(done, 300)); // it answers Twilio first, then saves
    return { status: r.status, text };
  };
  const sent = () => db.select().from(outboundMessages).where(inArray(outboundMessages.recipient, [elder, office, mail, "+19735550199"]));
  beforeAll(async () => {
    c = (await db.insert(churches).values({ slug: `phone-${Date.now()}`, name: "T", location: "T", serviceTime: "11" }))[0].insertId;
    const app = express();
    app.use(express.urlencoded({ extended: false }));
    registerPrayerLineRoutes(app, { database: async () => db, churchId: async () => c });
    const server = app.listen(0);
    close = () => server.close();
    url = `http://localhost:${(server.address() as AddressInfo).port}`;
    vi.stubEnv("APP_URL", url);
    vi.stubEnv("TWILIO_AUTH_TOKEN", "tok");
    vi.stubEnv("ALERT_EMAILS", mail);
    await setChurchTextNumber(db, "");
    await setTextsApproved(db, false);
    await setDeskPerson(db, "prayer", { name: "Elder", phone: elder });
    await setDeskPerson(db, "office", { name: "Deacon", phone: office });
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    close();
    await setPrayerLineNewMenu(db, false);
    await setChurchTextNumber(db, "");
    await setTextsApproved(db, false);
    await db.delete(appSettings).where(inArray(appSettings.name, ["phoneDesk:prayer", "phoneDesk:office"]));
    await db.delete(outboundMessages).where(inArray(outboundMessages.recipient, [elder, office, mail, "+19735550199"]));
    await db.delete(churches).where(eq(churches.id, c));
  });
  const from = "+19735550199";

  it("leaves the prayer line as it was until it is switched", async () => {
    expect((await call("/api/twilio/voice", { From: from, To: PRAY, CallSid: "p0" })).text).toContain("To leave a prayer request, press 1");
    expect((await fetch(url + "/api/twilio/choice/main", { method: "POST" })).status).toBe(403);
  });
  it("greets callers with the recordings and sends each choice to the right person", async () => {
    await setChurchTextNumber(db, MAIN);
    expect((await call("/api/twilio/voice", { From: from, To: PRAY, CallSid: "p2" })).text).toContain("To leave a prayer request, press 1");
    await setPrayerLineNewMenu(db, true);
    const hi = (await call("/api/twilio/voice", { From: from, To: MAIN, CallSid: "m1" })).text;
    expect(hi).toContain(`${url}/phone/welcome.mp3`);
    expect((await call("/api/twilio/voice", { From: from, To: PRAY, CallSid: "p1" })).text).toContain("/phone/prayer-line.mp3");
    const times = (await call("/api/twilio/choice/main", { From: from, To: MAIN, CallSid: "m1", Digits: "1" })).text;
    expect(times).toContain("service-times.mp3");
    expect(times).not.toContain("map-link.mp3"); // texting isn't approved yet
    expect((await call("/api/twilio/choice/main", { From: from, To: MAIN, CallSid: "m1", Digits: "3" })).text).toMatch(/prayer-message\.mp3.*<Record/);
    await call("/api/twilio/recording", { CallSid: "m1", RecordingUrl: "https://api.twilio.com/x", RecordingDuration: "21" });
    const got = await sent();
    expect(got.filter(m => m.channel === "sms").map(m => m.recipient)).toEqual([elder]);
    expect(got.find(m => m.channel === "sms")!.body).toContain("Prayer request, from (973) 555-0199 (21 sec). Listen: ");
    const link = /Listen: (\S+)/.exec(got.find(m => m.channel === "sms")!.body)![1];
    expect(await (await fetch(link)).text()).toContain("Call back");
  });
  it("rings the office for funerals by day, then takes a message", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-16T15:00:00Z"), toFake: ["Date"] });
    await call("/api/twilio/voice", { From: from, To: MAIN, CallSid: "m2" });
    expect((await call("/api/twilio/choice/main", { From: from, To: MAIN, CallSid: "m2", Digits: "5" })).text).toContain(`<Number>${office}</Number>`);
    vi.setSystemTime(new Date("2026-12-17T03:00:00Z"));
    expect((await call("/api/twilio/choice/prayer", { From: from, To: PRAY, CallSid: "m2", Digits: "2" })).text).toContain("leave-message.mp3");
    vi.useRealTimers();
    expect((await call("/api/twilio/rang", { DialCallStatus: "no-answer" })).text).toContain("leave-message.mp3");
    expect((await call("/api/twilio/rang", { DialCallStatus: "completed" })).text).not.toContain("<Play>");
    await call("/api/twilio/recording", { CallSid: "m2", RecordingUrl: "https://api.twilio.com/y", RecordingDuration: "9" });
    expect((await sent()).filter(m => m.recipient === office).map(m => m.body)[0]).toContain("URGENT: death in the family");
  });
  it("ignores hang-ups, and texts the map only when asked and approved", async () => {
    const before = (await sent()).length;
    await call("/api/twilio/voice", { From: from, To: MAIN, CallSid: "m3" });
    await call("/api/twilio/choice/main", { From: from, To: MAIN, CallSid: "m3", Digits: "2" });
    await call("/api/twilio/recording", { CallSid: "m3", RecordingUrl: "https://api.twilio.com/z", RecordingDuration: "1" });
    await call("/api/twilio/map/main", { From: from, To: MAIN, CallSid: "m3", Digits: "1" });
    expect((await sent()).length).toBe(before);
    await setTextsApproved(db, true);
    expect((await call("/api/twilio/choice/main", { From: from, To: MAIN, CallSid: "m3", Digits: "1" })).text).toContain("map-link.mp3");
    await call("/api/twilio/map/main", { From: from, To: MAIN, CallSid: "m3", Digits: "1" });
    expect((await sent()).filter(m => m.kind === "map_link").map(m => m.recipient)).toEqual([from]);
    expect((await db.select().from(prayerMessages).where(eq(prayerMessages.callSid, "m3")))[0]).toMatchObject({ desk: "office", body: "New or planning a visit" });
  });
});
