import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { countSegments, fullText } from "@shared/texts";
import { churches, outboundMessages } from "../drizzle/schema";
import * as t from "./churchTexts";
import { importRoster, groupsOf, ensureGroups } from "./groupChat";
import { deliverDueMessages, setChurchTextNumber, setTextsApproved } from "./messaging";
import { contactInput, listContacts, saveContact } from "./serving";
import * as v from "./voicePrayer";

describe("what a text costs", () => {
  it("counts parts the way phone companies do", () => {
    expect([countSegments(""), countSegments("a".repeat(160)), countSegments("a".repeat(161)), countSegments("🙏".padEnd(70)), countSegments("🙏".padEnd(71))]).toEqual([0, 1, 2, 1, 2]);
  });
  it("adds the church name and opt-out once, with plain characters", () => {
    const text = fullText("Bishop’s Wednesday prayer is ready. Tap to listen: https://lifeline-production-b479796c.up.railway.app/c/wholelife/prayer");
    expect(text).toMatch(/^WholeLife: Bishop's .* Reply STOP to opt out$/);
    expect(countSegments(text)).toBe(1);
    expect(fullText(text)).toBe(text);
  });
});
describe("recorded prayers", () => {
  const head = (s: string) => Buffer.from(s.padEnd(20, "x"), "latin1");
  it("accepts sound files by their contents, not their name", () => {
    expect([head("\0\0\0 ftypM4A "), head("\x1aE\xdf\xa3"), head("ID3"), head("<html>"), head("%PDF-1.7")].map(v.audioType)).toEqual(["audio/mp4", "audio/webm", "audio/mpeg", null, null]);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("texts and prayers in the database", () => {
  const db = drizzle(process.env.DATABASE_URL!);
  const phones = ["+19735550111", "+19735550112", "+19735550113"];
  let c = 0;
  const person = (name: string, phone: string, news = true) => saveContact(db, c, contactInput.parse({ name, phone, news, serving: true }));
  const mail = () => db.select().from(outboundMessages).where(inArray(outboundMessages.recipient, phones));
  beforeAll(async () => {
    c = (await db.insert(churches).values({ slug: `texts-${Date.now()}`, name: "T", location: "T", serviceTime: "11" }))[0].insertId;
    await db.delete(outboundMessages).where(inArray(outboundMessages.recipient, phones));
    await ensureGroups(db, c);
    await importRoster(db, c, "Ruth Green\nEli Stone\nNot Signed", "Naomi");
    await person("Ruth Green", phones[0]);
    await person("Josh Reed", phones[1]);
    await person("Eli Stone", phones[2], false); // serving reminders only
    for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"]) vi.stubEnv(k, "test");
    vi.stubEnv("TWILIO_FROM", "+18666557729");
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(async () => {
    vi.unstubAllEnvs();
    await setChurchTextNumber(db, "");
    await db.delete(outboundMessages).where(inArray(outboundMessages.recipient, phones));
    await db.delete(churches).where(eq(churches.id, c));
  });

  it("sends nothing without the church number, then only to people who agreed to news", async () => {
    await setChurchTextNumber(db, "");
    expect(await t.send(db, c, { body: "Service at 11", groupId: 0, people: 2 })).toHaveProperty("problem");
    await setChurchTextNumber(db, "+18445550100");
    await setTextsApproved(db, true);
    expect(await t.send(db, c, { body: "Service at 11", groupId: 0, people: 3 })).toHaveProperty("problem"); // list changed
    expect(await t.send(db, c, { body: "Service at 11", groupId: 0, people: 2 })).toEqual({ people: 2 });
    expect(await t.send(db, c, { body: "Service at 11", groupId: 0, people: 2 })).toHaveProperty("problem"); // double tap
    const naomi = ((await groupsOf(db, c)) as any[]).find(g => g.name === "Naomi").id;
    expect(await t.send(db, c, { body: "Naomi meets tonight", groupId: naomi, people: 1 })).toEqual({ people: 1 });
    expect((await mail()).map(m => `${m.recipient} ${m.subject}`).sort()).toEqual([`${phones[0]} Everyone`, `${phones[0]} Naomi`, `${phones[1]} Everyone`]);
    expect((await t.overview(db, c)).sent.map(s => [s.to, s.people]).filter(s => s[0] === "Naomi")[0]).toEqual(["Naomi", 1]);
  });
  it("texts from the church number, and holds them if there isn't one", async () => {
    const from: string[] = [];
    vi.stubGlobal("fetch", async (_: string, o: any) => (from.push(o.body.get("From")), new Response("{}", { status: 201 })));
    await setChurchTextNumber(db, "");
    await deliverDueMessages();
    expect((await mail()).every(m => !m.sentAt && m.attempts === 0)).toBe(true);
    from.length = 0;
    await setChurchTextNumber(db, "+18445550100");
    await setTextsApproved(db, true);
    await deliverDueMessages();
    expect((await mail()).every(m => m.sentAt)).toBe(true);
    expect(from.filter(f => f === "+18445550100")).toHaveLength(3);
  });
  it("saves replies, answers once a day, and STOP takes someone off the list", async () => {
    const before = (await db.select({ id: outboundMessages.id }).from(outboundMessages)).length;
    expect(await t.saveReply(db, c, phones[0], "I can't make it")).toBe(t.NO_REPLY);
    expect(await t.saveReply(db, c, phones[0], "Sorry")).toBe("");
    expect((await t.overview(db, c)).replies.map(r => [r.name, r.body])).toEqual([["Ruth Green", "Sorry"], ["Ruth Green", "I can't make it"]]);
    expect((await db.select({ id: outboundMessages.id }).from(outboundMessages)).length).toBe(before); // no one's phone is texted
    await t.optOut(db, c, phones[0]);
    expect((await listContacts(db, c)).map(p => p.name)).toEqual(["Eli Stone", "Josh Reed"]);
  });
  it("keeps a prayer and refuses other files", async () => {
    const sound = Buffer.concat([Buffer.from("\0\0\0 ftypM4A ", "latin1"), Buffer.alloc(300, 7)]);
    const input = { title: "Monday Prayer", speaker: "Bishop", seconds: 5 };
    expect(await v.save(db, c, { ...input, audio: sound.toString("base64") })).toBe(true);
    expect(await v.save(db, c, { ...input, audio: Buffer.alloc(300, "<html>").toString("base64") })).toBe(false);
    const [row] = await v.list(db, c);
    expect(row).toMatchObject({ title: "Monday Prayer", seconds: 5 });
    expect(row).not.toHaveProperty("data");
    const out: any = { head: {}, code: 200 };
    const res: any = { set: (a: any, b?: any) => (Object.assign(out.head, typeof a === "string" ? { [a]: b } : a), res), removeHeader() {}, status: (n: number) => ((out.code = n), res), send: (d: any) => (out.body = d), end: (d: any) => (out.body = d) };
    await v.stream(db, c, row.id, { headers: { range: "bytes=0-1" } } as any, res);
    expect([out.code, out.body.length, out.head["Content-Range"]]).toEqual([206, 2, `bytes 0-1/${sound.length}`]);
    await v.remove(db, c, row.id);
    expect(await v.list(db, c)).toEqual([]);
  });
});
