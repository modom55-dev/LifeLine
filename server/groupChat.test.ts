import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { churches } from "../drizzle/schema";
import * as chat from "./groupChat";

describe("pasted lists", () => {
  it("reads group headings, leaders and bullets", () => {
    expect(chat.parseRoster("[Naomi]\n* Ruth  Green\n- Dorcas Hill\n\n[Security]\nEli Stone")).toEqual([
      { group: "Naomi", name: "Ruth Green", leader: true },
      { group: "Naomi", name: "Dorcas Hill", leader: false },
      { group: "Security", name: "Eli Stone", leader: false },
    ]);
    expect(chat.parseRoster("Eli Stone", "Security")[0].group).toBe("Security");
  });
});

describe.skipIf(!process.env.DATABASE_URL)("group chats", () => {
  const db = drizzle(process.env.DATABASE_URL!);
  let c = 0;
  let other = 0;
  let g: Record<string, number> = {};
  const owner: chat.Viewer = { personId: 0, name: "Bishop Odom", owner: true };
  let ruth: chat.Viewer, eli: chat.Viewer;
  beforeAll(async () => {
    const make = async (s: string) => (await db.insert(churches).values({ slug: `${s}-${Date.now()}`, name: "T", location: "T", serviceTime: "11" }))[0].insertId;
    c = await make("chat");
    other = await make("chat-other");
    await chat.ensureGroups(db, c);
    await chat.ensureGroups(db, c);
    const added = await chat.importRoster(db, c, "[Naomi]\n*Ruth Green\nDorcas Hill\n[Security]\nEli Stone\nruth green\n[Nope]\nX Y");
    expect(added).toEqual({ added: 4, unknown: ["Nope"] });
    const admin = await chat.chatAdmin(db, c);
    g = Object.fromEntries(admin.groups.map((x: any) => [x.name, x.id]));
    const find = (n: string) => admin.groups[0].members.find(m => m.name === n)!;
    ruth = { personId: find("Ruth Green").id, name: "Ruth Green", owner: false };
    eli = { personId: find("Eli Stone").id, name: "Eli Stone", owner: false };
  });
  afterAll(async () => {
    for (const id of [c, other]) await db.delete(churches).where(eq(churches.id, id));
  });

  it("makes each group once and never duplicates a person", async () => {
    const admin = await chat.chatAdmin(db, c);
    expect(admin.groups).toHaveLength(chat.DEFAULT_GROUPS.length);
    expect(admin.people).toBe(3);
    expect(admin.open).toBe(false);
  });
  it("shows people only their own groups", async () => {
    expect((await chat.listGroups(db, c, eli)).map((x: any) => x.name)).toEqual(["Church Announcements", "Security"]);
    expect(await chat.thread(db, c, eli, g["Naomi"])).toBeNull();
    expect(await chat.post(db, c, eli, { groupId: g["Naomi"], kind: "message", body: "hi" })).toBe(false);
    expect(await chat.thread(db, other, owner, g["Naomi"])).toBeNull();
    expect((await chat.listGroups(db, c, owner)).length).toBe(chat.DEFAULT_GROUPS.length);
  });
  it("keeps announcements to leaders", async () => {
    const id = g["Church Announcements"];
    expect(await chat.post(db, c, eli, { groupId: id, kind: "message", body: "x" })).toBe(false);
    expect(await chat.post(db, c, owner, { groupId: id, kind: "message", body: "Welcome" })).toBe(true);
    expect((await chat.thread(db, c, eli, id))!.messages[0].author).toBe("Bishop Odom");
  });
  it("covers, answers, reports and removes", async () => {
    const id = g["Security"];
    await chat.post(db, c, eli, { groupId: id, kind: "cover", body: "Sunday door" });
    const m = (await chat.thread(db, c, ruth, id))!.messages[0];
    expect(await chat.answer(db, c, ruth, { id: m.id, answer: "yes" })).toBe(true);
    expect((await chat.thread(db, c, eli, id))!.messages[0].answers).toEqual([{ name: "Ruth Green", answer: "yes" }]);
    await chat.answer(db, c, ruth, { id: m.id, answer: null });
    expect((await chat.thread(db, c, eli, id))!.messages[0].answers).toEqual([]);
    expect(await chat.removeMessage(db, c, ruth, m.id)).toBe(false); // in Security, but not its leader or the author
    expect(await chat.reportMessage(db, c, ruth, m.id)).toBe(true);
    expect((await chat.thread(db, c, ruth, id))!.messages[0].reported).toBe(false);
    expect((await chat.thread(db, c, owner, id))!.messages[0].reported).toBe(true);
    expect(await chat.removeMessage(db, c, owner, m.id)).toBe(true);
    expect((await chat.thread(db, c, eli, id))!.messages).toEqual([]);
  });
  it("signs a phone in by code, and a new code or removal signs it out", async () => {
    const made = (await chat.makeCode(db, c, eli.personId))!;
    expect(made.code).toMatch(/^\d{6}$/);
    const p = (await chat.personFromCode(db, c, made.code))!;
    expect(await chat.personFromCode(db, other, made.code)).toBeNull();
    const token = chat.chatToken(p.id, p.codeHash!);
    expect((await chat.personFromToken(db, c, token))?.name).toBe("Eli Stone");
    expect(await chat.personFromToken(db, c, token.replace(/.$/, x => (x === "a" ? "b" : "a")))).toBeNull();
    expect(await chat.makeCode(db, other, eli.personId)).toBeNull();
    await chat.makeCode(db, c, eli.personId);
    expect(await chat.personFromToken(db, c, token)).toBeNull();
    await chat.removePerson(db, c, eli.personId);
    expect(await chat.makeCode(db, c, eli.personId)).toBeNull();
    expect(await chat.thread(db, c, eli, g["Security"])).toBeNull();
  });
  it("opens and closes", async () => {
    await chat.setChatsOpen(db, c, true);
    expect(await chat.chatsOpen(db, c)).toBe(true);
    await chat.setChatsOpen(db, c, false);
    expect(await chat.chatsOpen(db, c)).toBe(false);
  });
});
