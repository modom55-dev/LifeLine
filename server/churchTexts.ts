import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import { countSegments, fullText, TEXT_PRICE } from "@shared/texts";
import { chatMembers, chatPeople, outboundMessages, servingContacts, textReplies } from "../drizzle/schema";
import { chatsOpen, ensureGroups, groupsOf } from "./groupChat";
import { churchTextNumber, mainNumber, messagingConfig, prayerLineNewMenu } from "./messaging";
import { deskPerson } from "./phoneMenu";
import { keysOf, listContacts, nameKey, toE164 } from "./serving";

/**
 * Texts to the church family, or to one ministry group, from the church's text number.
 * Only people who agreed to church news are texted. Groups are the ones already in Group chats.
 */
type Db = any;
const KIND = "church_text";
export const NO_REPLY =
  "WholeLife Community Church: Thank you! This number isn't watched, so please message your team leader in the LifeLine app. For prayer, text (866) 655-7729. In an emergency, call 911. Reply STOP to opt out.";

export const sendInput = z.object({
  body: z.string().trim().min(5, "Write your message first.").max(600, "Please shorten the message."),
  /** 0 = everyone who agreed to church news. */
  groupId: z.number().int().min(0),
  /** How many people the sender was shown, so nobody texts more people than they approved. */
  people: z.number().int().positive(),
});
export async function audiences(db: Db, churchId: number) {
  const contacts = (await listContacts(db, churchId)).filter(c => c.news);
  const unique = (list: typeof contacts) => [...new Map(list.map(c => [c.phone, c])).values()];
  await ensureGroups(db, churchId);
  const groups = (await groupsOf(db, churchId)) as { id: number; name: string; everyone: boolean }[];
  const links = (await db
    .select({ groupId: chatMembers.groupId, name: chatPeople.name })
    .from(chatMembers)
    .innerJoin(chatPeople, eq(chatPeople.id, chatMembers.personId))
    .where(and(eq(chatPeople.churchId, churchId), eq(chatPeople.active, true)))) as { groupId: number; name: string }[];
  const all = { id: 0, name: "Everyone", members: 0, contacts: unique(contacts) };
  return [
    all,
    ...groups
      .filter(g => !g.everyone)
      .map(g => {
        const names = new Set(links.filter(l => l.groupId === g.id).map(l => nameKey(l.name)));
        return { id: g.id, name: g.name, members: names.size, contacts: unique(contacts.filter(c => keysOf(c).some(k => names.has(k)))) };
      }),
  ];
}

export async function overview(db: Db, churchId: number) {
  const [number, approved, people, groups, replies, sent, open] = await Promise.all([
    mainNumber(db),
    churchTextNumber(db),
    listContacts(db, churchId),
    audiences(db, churchId),
    db.select().from(textReplies).where(eq(textReplies.churchId, churchId)).orderBy(desc(textReplies.id)).limit(50),
    db.select().from(outboundMessages).where(eq(outboundMessages.kind, KIND)).orderBy(desc(outboundMessages.id)).limit(1500),
    chatsOpen(db, churchId),
  ]);
  // One row per message, not per person.
  const batches = new Map<string, { body: string; at: Date; to: string; people: number; sent: number; failed: number }>();
  for (const m of sent as (typeof outboundMessages.$inferSelect)[]) {
    const key = `${m.createdAt.getTime()}:${m.subject}`;
    const row = batches.get(key) ?? { body: m.body, at: m.createdAt, to: m.subject ?? "", people: 0, sent: 0, failed: 0 };
    row.people += 1;
    if (m.sentAt) row.sent += 1;
    else if (m.attempts >= 5) row.failed += 1;
    batches.set(key, row);
  }
  return {
    number,
    approved: Boolean(approved),
    prayerMenu: await prayerLineNewMenu(db),
    desks: { prayer: await deskPerson(db, "prayer"), office: await deskPerson(db, "office") },
    connected: messagingConfig.smsReady,
    chatsOpen: open,
    price: TEXT_PRICE,
    people: people.map(c => ({ id: c.id, name: c.name, alsoListedAs: c.alsoListedAs, phone: c.phone, news: c.news, serving: c.serving, agreedHow: c.agreedHow, agreedAt: c.agreedAt })),
    groups: groups.map(g => ({ id: g.id, name: g.name, members: g.members, people: g.contacts.length })),
    replies: (replies as (typeof textReplies.$inferSelect)[]).map(r => ({ id: r.id, name: r.name, phone: r.phone, body: r.body, at: r.createdAt })),
    sent: [...batches.values()].slice(0, 15),
  };
}

export type SendResult = { people: number } | { problem: string };
export async function send(db: Db, churchId: number, input: z.infer<typeof sendInput>, now = new Date()): Promise<SendResult> {
  if (!messagingConfig.smsReady || !(await churchTextNumber(db))) return { problem: "The church text number isn't set up yet, so nothing was sent." };
  const to = (await audiences(db, churchId)).find(g => g.id === input.groupId);
  if (!to?.contacts.length) return { problem: "Nobody in that group has signed up for church texts yet." };
  if (to.contacts.length !== input.people) return { problem: `The list just changed to ${to.contacts.length} people. Please check it and send again.` };
  const body = fullText(input.body);
  if (countSegments(body) > 4) return { problem: "Please shorten the message." };
  // A double tap, or two leaders at once, must not text everyone twice.
  const [again] = await db
    .select({ id: outboundMessages.id })
    .from(outboundMessages)
    .where(and(eq(outboundMessages.kind, KIND), eq(outboundMessages.subject, to.name), eq(outboundMessages.body, body), gte(outboundMessages.createdAt, new Date(now.getTime() - 30 * 60 * 1000))))
    .limit(1);
  if (again) return { problem: "That same message was just sent to this group." };
  await db.insert(outboundMessages).values(to.contacts.map(c => ({ channel: "sms" as const, kind: KIND, recipient: c.phone, subject: to.name, body, sendAfter: now, createdAt: now })));
  return { people: to.contacts.length };
}

/** A text came back to the church number: save it for leaders, and answer once a day. Nobody's phone is notified. */
export async function saveReply(db: Db, churchId: number, from: string, body: string, now = new Date()) {
  const phone = toE164(from) ?? from.slice(0, 32);
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const recent = await db
    .select({ id: textReplies.id })
    .from(textReplies)
    .where(and(eq(textReplies.churchId, churchId), eq(textReplies.phone, phone), gte(textReplies.createdAt, dayAgo)))
    .limit(20);
  if (recent.length < 20) {
    const person = (await listContacts(db, churchId)).find(c => c.phone === phone);
    await db.insert(textReplies).values({ churchId, phone, name: person?.name ?? "", body: body.slice(0, 1600) || "(no text)", createdAt: now });
  }
  return recent.length || !(await churchTextNumber(db)) ? "" : NO_REPLY;
}

/** Someone texted STOP to the church number: the carrier blocks them, and they come off the list. */
export async function optOut(db: Db, churchId: number, from: string) {
  const phone = toE164(from);
  if (!phone) return;
  const mine = (await listContacts(db, churchId)).filter(c => c.phone === phone).map(c => c.id);
  if (mine.length) await db.delete(servingContacts).where(inArray(servingContacts.id, mine));
}
