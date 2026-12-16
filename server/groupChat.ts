import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { appSettings, chatAnswers, chatGroups, chatMembers, chatMessages, chatPeople } from "../drizzle/schema";
import { ENV } from "./_core/env";

/**
 * Ministry group chats. Members have no accounts, so each person gets a private 6-digit code;
 * their phone remembers them after that. A person sees only the groups they were added to.
 * Until the owner opens the chats, only the owner can see them.
 */
export const CHAT_COOKIE = "ll_chat";
export const CHAT_COOKIE_MS = 365 * 24 * 60 * 60 * 1000;
export const OWNER_PERSON = 0;

type Db = any;
type Group = typeof chatGroups.$inferSelect;
/** Someone using the chats: the owner, or a person signed in with a code. */
export type Viewer = { personId: number; name: string; owner: boolean };

export const DEFAULT_GROUPS = [
  { name: "Church Announcements", description: "Updates from church leadership", everyone: true, leadersPost: true },
  { name: "The Brotherhood", description: "Men's ministry" },
  { name: "Naomi", description: "Women's ministry" },
  { name: "Thrive", description: "Naomi · young ladies 18 to 24" },
  { name: "Flourish", description: "Naomi · women 25 to 35" },
  { name: "Hospitality", description: "Greeters, ushers and kitchen" },
  { name: "Praise & Worship", description: "Singers and musicians" },
  { name: "Media & Sound", description: "Audio, video and livestream" },
  { name: "Security", description: "Safety team" },
  { name: "Kids Kingdom", description: "Adult children's workers" },
  { name: "Ministry Leaders", description: "Leaders of every ministry" },
];

const hmac = (value: string) => createHmac("sha256", ENV.cookieSecret || "lifeline-chat").update(value).digest("hex");
export const hashCode = (churchId: number, code: string) => hmac(`chat-code:${churchId}:${code}`);
const sign = (id: number, codeHash: string) => hmac(`chat-device:${id}:${codeHash}`);
/** Cookie value that keeps this phone signed in. A new code signs it out. */
export const chatToken = (id: number, codeHash: string) => `${id}.${sign(id, codeHash)}`;

export async function personFromToken(db: Db, churchId: number, token: string | null | undefined) {
  const match = /^(\d{1,10})\.([a-f0-9]{64})$/.exec(token ?? "");
  if (!match) return null;
  const [person] = await db
    .select()
    .from(chatPeople)
    .where(and(eq(chatPeople.id, Number(match[1])), eq(chatPeople.churchId, churchId), eq(chatPeople.active, true)))
    .limit(1);
  if (!person?.codeHash) return null;
  return timingSafeEqual(Buffer.from(sign(person.id, person.codeHash)), Buffer.from(match[2])) ? person : null;
}

export async function personFromCode(db: Db, churchId: number, code: string) {
  const [person] = await db
    .select()
    .from(chatPeople)
    .where(and(eq(chatPeople.churchId, churchId), eq(chatPeople.codeHash, hashCode(churchId, code)), eq(chatPeople.active, true)))
    .limit(1);
  return person ?? null;
}

/** Gives a person a new code. It is shown once and only its hash is kept. */
export async function makeCode(db: Db, churchId: number, personId: number) {
  const [person] = await db
    .select({ name: chatPeople.name })
    .from(chatPeople)
    .where(and(eq(chatPeople.id, personId), eq(chatPeople.churchId, churchId), eq(chatPeople.active, true)))
    .limit(1);
  if (!person) return null;
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = String(randomInt(100000, 1000000));
    const [taken] = await db
      .select({ id: chatPeople.id })
      .from(chatPeople)
      .where(and(eq(chatPeople.churchId, churchId), eq(chatPeople.codeHash, hashCode(churchId, code))))
      .limit(1);
    if (taken) continue;
    await db.update(chatPeople).set({ codeHash: hashCode(churchId, code) }).where(eq(chatPeople.id, personId));
    return { name: person.name as string, code };
  }
  throw new Error("Could not find an unused code.");
}

// ---- Open or closed ----

const openKey = (churchId: number) => `groupChatsOpen:${churchId}`;
export async function chatsOpen(db: Db, churchId: number) {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.name, openKey(churchId))).limit(1);
  return row?.value === "yes";
}
export async function setChatsOpen(db: Db, churchId: number, open: boolean) {
  const value = open ? "yes" : "no";
  await db.insert(appSettings).values({ name: openKey(churchId), value }).onDuplicateKeyUpdate({ set: { value } });
}

// ---- Groups and people ----

export async function ensureGroups(db: Db, churchId: number) {
  const [any] = await db.select({ id: chatGroups.id }).from(chatGroups).where(eq(chatGroups.churchId, churchId)).limit(1);
  if (any) return;
  await db
    .insert(chatGroups)
    .values(DEFAULT_GROUPS.map((g, sort) => ({ churchId, everyone: false, leadersPost: false, ...g, sort })))
    .onDuplicateKeyUpdate({ set: { churchId: sql`churchId` } });
}

export const groupsOf = (db: Db, churchId: number) =>
  db.select().from(chatGroups).where(eq(chatGroups.churchId, churchId)).orderBy(asc(chatGroups.sort), asc(chatGroups.id));

/** What this person may do in a group, or null if they aren't in it. */
export async function accessTo(db: Db, churchId: number, viewer: Viewer, groupId: number) {
  const [group] = await db
    .select()
    .from(chatGroups)
    .where(and(eq(chatGroups.id, groupId), eq(chatGroups.churchId, churchId)))
    .limit(1);
  if (!group) return null;
  if (viewer.owner) return { group, leader: true, canPost: true };
  const [member] = await db
    .select()
    .from(chatMembers)
    .where(and(eq(chatMembers.groupId, groupId), eq(chatMembers.personId, viewer.personId)))
    .limit(1);
  if (!member && !group.everyone) return null;
  const leader = Boolean(member?.leader);
  return { group, leader, canPost: leader || !group.leadersPost };
}

async function roster(db: Db, churchId: number, groups: any[]) {
  const people = await db
    .select({ id: chatPeople.id, name: chatPeople.name, codeHash: chatPeople.codeHash })
    .from(chatPeople)
    .where(and(eq(chatPeople.churchId, churchId), eq(chatPeople.active, true)))
    .orderBy(asc(chatPeople.name));
  const ids = groups.map(g => g.id);
  const links = ids.length ? await db.select().from(chatMembers).where(inArray(chatMembers.groupId, ids)) : [];
  return new Map<number, { id: number; name: string; leader: boolean; hasCode: boolean }[]>(
    groups.map(g => {
      const mine = new Map(links.filter((l: any) => l.groupId === g.id).map((l: any) => [l.personId, l.leader]));
      return [
        g.id,
        people
          .filter((p: any) => g.everyone || mine.has(p.id))
          .map((p: any) => ({ id: p.id, name: p.name, leader: Boolean(mine.get(p.id)), hasCode: Boolean(p.codeHash) })),
      ];
    })
  );
}

export async function listGroups(db: Db, churchId: number, viewer: Viewer) {
  const all = await groupsOf(db, churchId);
  const members = await roster(db, churchId, all);
  const mine = all.filter((g: any) => viewer.owner || members.get(g.id)!.some(m => m.id === viewer.personId));
  return Promise.all(
    (mine as Group[]).map(async g => {
      const [last] = await db
        .select({ id: chatMessages.id, body: chatMessages.body, authorName: chatMessages.authorName, createdAt: chatMessages.createdAt })
        .from(chatMessages)
        .where(and(eq(chatMessages.groupId, g.id), isNull(chatMessages.removedAt)))
        .orderBy(desc(chatMessages.id))
        .limit(1);
      return { id: g.id, name: g.name, description: g.description, members: members.get(g.id)!.length, last: last ?? null };
    })
  );
}

/** The newest messages, oldest first, with who answered. Phone numbers are never part of this. */
export async function thread(db: Db, churchId: number, viewer: Viewer, groupId: number) {
  const access = await accessTo(db, churchId, viewer, groupId);
  if (!access) return null;
  const rows = (
    await db
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.groupId, groupId), isNull(chatMessages.removedAt)))
      .orderBy(desc(chatMessages.id))
      .limit(100)
  ).reverse();
  const ids = rows.map((r: any) => r.id);
  const answers = ids.length ? await db.select().from(chatAnswers).where(inArray(chatAnswers.messageId, ids)) : [];
  const members = (await roster(db, churchId, [access.group])).get(groupId)!;
  return {
    group: { id: groupId, name: access.group.name, description: access.group.description, leadersPost: access.group.leadersPost },
    canPost: access.canPost,
    members: members.map(m => ({ name: m.name, leader: m.leader })),
    messages: (rows as (typeof chatMessages.$inferSelect)[]).map(m => {
      const got = (answers as (typeof chatAnswers.$inferSelect)[]).filter(a => a.messageId === m.id);
      const mine = m.personId === viewer.personId;
      return {
        id: m.id,
        author: m.authorName,
        kind: m.kind as "message" | "cover" | "availability",
        body: m.body,
        createdAt: m.createdAt,
        mine,
        canRemove: mine || access.leader,
        reported: access.leader && Boolean(m.reportedAt),
        answers: got.map(a => ({ name: a.name, answer: a.answer })),
        myAnswer: (got.find(a => a.personId === viewer.personId)?.answer ?? null) as "yes" | "no" | "maybe" | null,
      };
    }),
  };
}

export const postInput = z.object({
  groupId: z.number().int().positive(),
  kind: z.enum(["message", "cover", "availability"]),
  body: z.string().trim().min(1, "Type a message first.").max(1000),
});
export async function post(db: Db, churchId: number, viewer: Viewer, input: z.infer<typeof postInput>) {
  const access = await accessTo(db, churchId, viewer, input.groupId);
  if (!access?.canPost) return false;
  await db.insert(chatMessages).values({
    ...input,
    personId: viewer.personId,
    authorName: viewer.name,
    createdAt: new Date(),
  });
  return true;
}

/** A message this person can see, with what they may do to it. */
async function messageFor(db: Db, churchId: number, viewer: Viewer, id: number) {
  const [message] = await db
    .select()
    .from(chatMessages)
    .where(and(eq(chatMessages.id, id), isNull(chatMessages.removedAt)))
    .limit(1);
  if (!message) return null;
  const access = await accessTo(db, churchId, viewer, message.groupId);
  return access ? { message, leader: access.leader } : null;
}
export const answerInput = z.object({ id: z.number().int().positive(), answer: z.enum(["yes", "no", "maybe"]).nullable() });
export async function answer(db: Db, churchId: number, viewer: Viewer, input: z.infer<typeof answerInput>) {
  const found = await messageFor(db, churchId, viewer, input.id);
  if (!found || found.message.kind === "message") return false;
  if (!input.answer)
    await db.delete(chatAnswers).where(and(eq(chatAnswers.messageId, input.id), eq(chatAnswers.personId, viewer.personId)));
  else
    await db
      .insert(chatAnswers)
      .values({ messageId: input.id, personId: viewer.personId, name: viewer.name, answer: input.answer })
      .onDuplicateKeyUpdate({ set: { answer: input.answer } });
  return true;
}
export async function removeMessage(db: Db, churchId: number, viewer: Viewer, id: number) {
  const found = await messageFor(db, churchId, viewer, id);
  if (!found || !(found.leader || found.message.personId === viewer.personId)) return false;
  await db.update(chatMessages).set({ removedAt: new Date() }).where(eq(chatMessages.id, id));
  return true;
}
export async function reportMessage(db: Db, churchId: number, viewer: Viewer, id: number) {
  if (!(await messageFor(db, churchId, viewer, id))) return false;
  await db.update(chatMessages).set({ reportedAt: new Date() }).where(eq(chatMessages.id, id));
  return true;
}

// ---- Owner's tools ----

export async function chatAdmin(db: Db, churchId: number) {
  const groups = await groupsOf(db, churchId);
  const members = await roster(db, churchId, groups);
  const people = await db
    .select({ id: chatPeople.id })
    .from(chatPeople)
    .where(and(eq(chatPeople.churchId, churchId), eq(chatPeople.active, true)));
  return {
    open: await chatsOpen(db, churchId),
    people: people.length as number,
    groups: (groups as Group[]).map(g => ({ id: g.id, name: g.name, description: g.description, everyone: g.everyone, members: members.get(g.id)! })),
  };
}

const tidy = (v: string) => v.replace(/\s+/g, " ").trim();
/**
 * Reads a pasted list. A line in [brackets] starts a group; every line after it is one person.
 * A * before a name makes that person a leader of the group.
 */
export function parseRoster(text: string, fallbackGroup = "") {
  const out: { group: string; name: string; leader: boolean }[] = [];
  let group = fallbackGroup;
  for (const raw of text.split(/\r?\n/)) {
    const line = tidy(raw);
    if (!line) continue;
    const heading = /^\[(.+)\]$/.exec(line);
    if (heading) {
      group = tidy(heading[1]);
      continue;
    }
    const leader = line.startsWith("*");
    const name = tidy(line.replace(/^[*•-]+/, ""));
    if (name && name.length <= 120) out.push({ group, name, leader });
  }
  return out;
}

/** Adds everyone in the list. People already there are kept, never duplicated. */
export async function importRoster(db: Db, churchId: number, text: string, groupName = "") {
  const groups = new Map<string, number>((await groupsOf(db, churchId)).map((g: any) => [g.name.toLowerCase(), g.id]));
  const rows = parseRoster(text, groupName);
  const unknown = new Set<string>();
  let added = 0;
  for (const r of rows) {
    const groupId = groups.get(r.group.toLowerCase());
    if (!groupId) {
      unknown.add(r.group || "(no group)");
      continue;
    }
    await db
      .insert(chatPeople)
      .values({ churchId, name: r.name, createdAt: new Date() })
      .onDuplicateKeyUpdate({ set: { active: true } });
    const [person] = await db
      .select({ id: chatPeople.id })
      .from(chatPeople)
      .where(and(eq(chatPeople.churchId, churchId), eq(chatPeople.name, r.name)))
      .limit(1);
    await db
      .insert(chatMembers)
      .values({ groupId, personId: person.id, leader: r.leader })
      .onDuplicateKeyUpdate({ set: r.leader ? { leader: true } : { personId: person.id } });
    added += 1;
  }
  return { added, unknown: [...unknown] };
}

async function ownsBoth(db: Db, churchId: number, groupId: number, personId: number) {
  const [g] = await db.select({ id: chatGroups.id }).from(chatGroups).where(and(eq(chatGroups.id, groupId), eq(chatGroups.churchId, churchId))).limit(1);
  const [p] = await db.select({ id: chatPeople.id }).from(chatPeople).where(and(eq(chatPeople.id, personId), eq(chatPeople.churchId, churchId))).limit(1);
  return Boolean(g && p);
}
export async function setMember(db: Db, churchId: number, groupId: number, personId: number, role: "leader" | "member" | "out") {
  if (!(await ownsBoth(db, churchId, groupId, personId))) return;
  if (role === "out")
    await db.delete(chatMembers).where(and(eq(chatMembers.groupId, groupId), eq(chatMembers.personId, personId)));
  else
    await db
      .insert(chatMembers)
      .values({ groupId, personId, leader: role === "leader" })
      .onDuplicateKeyUpdate({ set: { leader: role === "leader" } });
}
/** Takes a person out of every chat and signs their phone out. */
export async function removePerson(db: Db, churchId: number, personId: number) {
  const [p] = await db.select({ id: chatPeople.id }).from(chatPeople).where(and(eq(chatPeople.id, personId), eq(chatPeople.churchId, churchId))).limit(1);
  if (!p) return;
  await db.delete(chatMembers).where(eq(chatMembers.personId, personId));
  await db.update(chatPeople).set({ active: false, codeHash: null }).where(eq(chatPeople.id, personId));
}
