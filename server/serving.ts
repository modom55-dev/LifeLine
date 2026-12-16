import { and, asc, desc, eq, gt, gte, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { appSettings, outboundMessages, servingContacts } from "../drizzle/schema";
import { addDays, churchClock, messagingConfig } from "./messaging";
import { parseCsv } from "./sheetImport";

/**
 * Monday serving reminders, texted from the church's number, (866) 655-PRAY.
 * Who serves comes from the "WLCC Monthly Serving Schedule" sheet. Only people who agreed to
 * get texts are in servingContacts; everyone else on the schedule is reported to the leaders.
 * Nothing is texted until the owner turns reminders on.
 */
const DEFAULT_SHEET_ID = "1RaYGE-9b3xIY9QV5vayDWADx8q72RT01JZ6BdlPiISs";
const sheetId = () => (process.env.SERVING_SHEET_ID ?? "").trim() || DEFAULT_SHEET_ID;
const SEND_HOUR = 9;
const REMINDER = "serving_reminder";
const REPLY = "serving_reply";

type Db = any;
export type Assignment = { date: string; spot: string };
export type Serving = { name: string; assignments: Assignment[] };
type Contact = typeof servingContacts.$inferSelect;

const clean = (v?: string) => (v ?? "").replace(/\s+/g, " ").trim();
const label = (date: string, o: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...o });
/** Column heading for a date, e.g. "Wed Jan 6". */
export const columnFor = (date: string) => label(date, { weekday: "short", month: "short", day: "numeric" }).replace(",", "");
const tabFor = (date: string) => label(date, { month: "long", year: "numeric" });

const NICK: Record<string, string> = { josh: "joshua", mike: "michael" };
/** So "Josh Smith", "Joshua Smith" and "Robert Palmer, Jr." / "Robert Palmer" match. */
export function nameKey(name: string) {
  const words = name
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\b(jr|sr)\b\.?/g, " ")
    .replace(/[^a-z' -]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length) words[0] = NICK[words[0]] ?? words[0];
  return words.join(" ");
}

/** Who serves on one date. Throws if this isn't that month's tab, or the date isn't on it. */
export function servingOn(rows: string[][], date: string): { name: string; spot: string }[] {
  // Google returns the first tab when a tab name is missing, so insist on the right month.
  if (!rows.slice(0, 3).some(r => r.some(c => clean(c).toLowerCase().includes(tabFor(date).toLowerCase()))))
    throw new Error(`The serving schedule has no tab for ${tabFor(date)}.`);
  const head = rows.findIndex(r => clean(r[0]).toLowerCase().endsWith("team") && r.some(c => clean(c).toLowerCase().endsWith("spot")));
  const column = head < 0 ? -1 : rows[head].findIndex(c => clean(c).toLowerCase() === columnFor(date).toLowerCase());
  if (column < 0) throw new Error(`The serving schedule has no column for ${columnFor(date)}.`);
  const out: { name: string; spot: string }[] = [];
  for (const row of rows.slice(head + 1)) {
    const spot = clean(row[1]);
    const cell = clean(row[column]);
    if (!spot || !cell || /^[—–-]+$/.test(cell)) continue;
    for (const raw of cell.split(/,(?!\s*(?:jr|sr)\b)/i)) {
      const name = clean(raw);
      if (name && !/^no\b/i.test(name)) out.push({ name, spot });
    }
  }
  return out;
}

/** One entry per person for the Wednesday and Sunday after a Monday. */
export function servingWeek(days: { date: string; people: { name: string; spot: string }[] }[]): Serving[] {
  const byName = new Map<string, Serving>();
  for (const { date, people } of days)
    for (const { name, spot } of people) {
      const entry = byName.get(nameKey(name)) ?? { name, assignments: [] };
      entry.assignments.push({ date, spot });
      byName.set(nameKey(name), entry);
    }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadServingWeek(monday: string) {
  const tabs = new Map<string, string[][]>();
  const days = [];
  for (const date of [addDays(monday, 2), addDays(monday, 6)]) {
    const tab = tabFor(date);
    if (!tabs.has(tab)) {
      const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId())}/gviz/tq?tqx=out:csv&headers=0&sheet=${encodeURIComponent(tab)}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: "follow" });
      if (!response.ok || !(response.headers.get("content-type") ?? "").includes("csv"))
        throw new Error("The serving schedule couldn't be opened.");
      tabs.set(tab, parseCsv(await response.text()));
    }
    days.push({ date, people: servingOn(tabs.get(tab)!, date) });
  }
  return servingWeek(days);
}

// Plain characters only: curly quotes and dots would make each text cost more.
export function reminderText(name: string, assignments: Assignment[]) {
  const days = new Map<string, string[]>();
  for (const a of assignments) days.set(a.date, [...(days.get(a.date) ?? []), a.spot]);
  const lines = [...days].map(([date, spots]) => {
    const wednesday = new Date(`${date}T12:00:00Z`).getUTCDay() === 3;
    return `${columnFor(date)}: ${spots.join(", ").replace(/–/g, "-")}${wednesday ? " (arrive by 6:30 PM)" : ""}`;
  });
  return `WholeLife Community Church: Blessings, ${name.split(" ")[0]}! You're serving this week.\n${lines.join("\n")}\nCan't make it? Please tell your team lead, or reply here and the church office will see it. Thank you for serving! Reply STOP to opt out.`;
}
const WELCOME =
  "WholeLife Community Church: You're signed up for serving reminders, about 1 text a week when you're on the schedule. Msg & data rates may apply. Reply HELP for help, STOP to opt out.";
export const REPLY_ANSWER =
  "Thank you! The church office has your message. If you can't serve, please also tell your team lead. For prayer, start your text with PRAY.";

// ---- Contacts ----

export const toE164 = (phone: string) => {
  const d = phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return /^[2-9]\d{9}$/.test(d) ? `+1${d}` : null;
};
const phoneField = z.string().max(40).transform((v, ctx) => {
  const phone = toE164(v);
  if (!phone) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter a 10-digit cell number." });
  return phone ?? "";
});
const nameField = z.string().trim().min(3, "Enter your first and last name.").max(120);
export const joinInput = z.object({
  name: nameField,
  phone: phoneField,
  agree: z.literal(true, { message: "Check the box to agree to the texts." }),
  website: z.string().max(200).optional(),
});
export const contactInput = z.object({ name: nameField, phone: phoneField, alsoListedAs: z.string().trim().max(200).default("") });

export const listContacts = (db: Db, churchId: number): Promise<Contact[]> =>
  db.select().from(servingContacts).where(eq(servingContacts.churchId, churchId)).orderBy(asc(servingContacts.name));

const keysOf = (c: Pick<Contact, "name" | "alsoListedAs">) => [c.name, ...c.alsoListedAs.split(",")].map(nameKey).filter(Boolean);
export function matchContacts(week: Serving[], contacts: Contact[]) {
  const byKey = new Map<string, Contact>();
  for (const c of contacts) for (const k of keysOf(c)) if (!byKey.has(k)) byKey.set(k, c);
  // Someone listed under two names still gets one text.
  const texts = new Map<number, { contact: Contact; assignments: Assignment[] }>();
  const missing: Serving[] = [];
  for (const person of week) {
    const contact = byKey.get(nameKey(person.name));
    if (!contact) {
      missing.push(person);
      continue;
    }
    const entry = texts.get(contact.id) ?? { contact, assignments: [] };
    entry.assignments.push(...person.assignments);
    texts.set(contact.id, entry);
  }
  for (const t of texts.values()) t.assignments.sort((a, b) => a.date.localeCompare(b.date));
  return { texts: [...texts.values()], missing };
}

const queueText = (db: Db, kind: string, recipient: string, body: string, now: Date, subject?: string) =>
  db.insert(outboundMessages).values({ channel: "sms", kind, recipient, body, subject, sendAfter: now, createdAt: now });

/** A volunteer signs up on their own phone. Returns false if that name already has a different number. */
export async function join(db: Db, churchId: number, input: z.infer<typeof joinInput>, now = new Date()) {
  const existing = (await listContacts(db, churchId)).find(c => keysOf(c).includes(nameKey(input.name)));
  if (existing) return existing.phone === input.phone;
  await db.insert(servingContacts).values({ churchId, name: input.name, phone: input.phone, agreedHow: "web", agreedAt: now });
  if (await remindersOn(db, churchId)) await queueText(db, "serving_welcome", input.phone, WELCOME, now);
  return true;
}
/** A leader adds or corrects someone who agreed in person. */
export async function saveContact(db: Db, churchId: number, input: z.infer<typeof contactInput>, now = new Date()) {
  const { name, phone, alsoListedAs } = input;
  await db
    .insert(servingContacts)
    .values({ churchId, name, phone, alsoListedAs, agreedHow: "in_person", agreedAt: now })
    .onDuplicateKeyUpdate({ set: { phone, alsoListedAs, agreedHow: "in_person", agreedAt: now } });
}
export const removeContact = (db: Db, churchId: number, id: number) =>
  db.delete(servingContacts).where(and(eq(servingContacts.id, id), eq(servingContacts.churchId, churchId)));

// ---- On, off and sending ----

async function setting(db: Db, name: string) {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.name, name)).limit(1);
  return row?.value as string | undefined;
}
const putSetting = (db: Db, name: string, value: string) =>
  db.insert(appSettings).values({ name, value }).onDuplicateKeyUpdate({ set: { value } });
const onKey = (churchId: number) => `servingTextsOn:${churchId}`;
const sentKey = (churchId: number) => `servingSentFor:${churchId}`;
const lateKey = (churchId: number) => `servingLateFor:${churchId}`;
export const remindersOn = async (db: Db, churchId: number) => (await setting(db, onKey(churchId))) === "yes";
export const setReminders = (db: Db, churchId: number, on: boolean) => putSetting(db, onKey(churchId), on ? "yes" : "no");

const describe = (s: Serving) => `${s.name} (${s.assignments.map(a => `${columnFor(a.date)}: ${a.spot}`).join("; ")})`;

/** Monday from 9 AM church time: text everyone serving this week, once, and email the leaders a summary. */
export async function sendServingReminders(
  db: Db,
  churchId: number,
  now = new Date(),
  load: (monday: string) => Promise<Serving[]> = loadServingWeek
) {
  const clock = churchClock(now);
  if (clock.weekday !== 1 || clock.hour < SEND_HOUR || clock.hour >= 20) return "skipped";
  if (!(await remindersOn(db, churchId))) return "off";
  if ((await setting(db, sentKey(churchId))) === clock.date) return "done";
  const emailLeaders = (tx: Db, subject: string, body: string) =>
    messagingConfig.alertEmails.length
      ? tx.insert(outboundMessages).values(
          messagingConfig.alertEmails.map(recipient => ({ channel: "email", kind: "serving_summary", recipient, subject, body, sendAfter: now, createdAt: now }))
        )
      : undefined;
  let week: Serving[];
  try {
    week = await load(clock.date);
  } catch (error) {
    const why = error instanceof Error ? error.message : "The serving schedule couldn't be read.";
    if (clock.hour >= 12 && (await setting(db, lateKey(churchId))) !== clock.date) {
      await emailLeaders(db, "Serving reminders have NOT gone out", `${why}\n\nLifeLine keeps trying until 8 PM today.`);
      await putSetting(db, lateKey(churchId), clock.date);
    }
    throw new Error(why);
  }
  const { texts, missing } = matchContacts(week, await listContacts(db, churchId));
  await db.transaction(async (tx: Db) => {
    for (const t of texts) await queueText(tx, REMINDER, t.contact.phone, reminderText(t.contact.name, t.assignments), now, t.contact.name);
    const body = [
      texts.length ? `Texted:\n${texts.map(t => `- ${describe({ name: t.contact.name, assignments: t.assignments })}`).join("\n")}` : "No one was texted.",
      missing.length
        ? `On the schedule but not signed up for texts, so please reach them another way:\n${missing.map(m => `- ${describe(m)}`).join("\n")}`
        : "Everyone on the schedule is signed up for texts.",
    ].join("\n\n");
    await emailLeaders(tx, `Serving reminders: ${texts.length} texted, ${missing.length} not signed up`, body);
    await putSetting(tx, sentKey(churchId), clock.date);
  });
  return "sent";
}

export async function sendTest(db: Db, churchId: number, id: number, now = new Date()) {
  const contact = (await listContacts(db, churchId)).find(c => c.id === id);
  if (!contact) return false;
  const wednesday = addDays(churchClock(now).date, (3 - churchClock(now).weekday + 7) % 7);
  await queueText(db, "serving_test", contact.phone, `TEST. ${reminderText(contact.name, [{ date: wednesday, spot: "Sample spot" }])}`, now);
  return true;
}

// ---- Replies ----

/**
 * If this text is a volunteer answering a reminder from the past 6 days, pass it to the church office
 * and return the answer to send ("" for none). Returns null when it isn't, so it's handled as a prayer request.
 */
export async function volunteerReply(db: Db, churchId: number, from: string, body: string, officePhone: string, now = new Date()) {
  if (/^pray/i.test(body.trim())) return null;
  const phone = toE164(from);
  if (!phone) return null;
  const contact = (await listContacts(db, churchId)).find(c => c.phone === phone);
  if (!contact) return null;
  const ago = (hours: number) => new Date(now.getTime() - hours * 3600 * 1000);
  const [reminder] = await db
    .select({ id: outboundMessages.id })
    .from(outboundMessages)
    .where(and(eq(outboundMessages.recipient, phone), inArray(outboundMessages.kind, [REMINDER, "serving_test"]), isNotNull(outboundMessages.sentAt), gt(outboundMessages.sentAt, ago(144))))
    .limit(1);
  if (!reminder) return null;
  const recent = await db
    .select({ id: outboundMessages.id })
    .from(outboundMessages)
    .where(and(eq(outboundMessages.kind, REPLY), eq(outboundMessages.subject, contact.name), gte(outboundMessages.createdAt, ago(24))))
    .limit(10);
  if (recent.length < 10)
    await queueText(db, REPLY, officePhone, `Reply to the serving reminder from ${contact.name}, ${phone.slice(2)}: ${body.slice(0, 600) || "(no text)"}`, now, contact.name);
  return recent.length ? "" : REPLY_ANSWER;
}

export async function servingOverview(db: Db, churchId: number, now = new Date(), load = loadServingWeek) {
  const clock = churchClock(now);
  const monday = addDays(clock.date, clock.weekday === 1 ? 0 : (8 - clock.weekday) % 7);
  const contacts = await listContacts(db, churchId);
  let preview: { phoneName: string; text: string }[] = [];
  let missing: string[] = [];
  let problem = "";
  try {
    const m = matchContacts(await load(monday), contacts);
    preview = m.texts.map(t => ({ phoneName: t.contact.name, text: reminderText(t.contact.name, t.assignments) }));
    missing = m.missing.map(describe);
  } catch (error) {
    problem = error instanceof Error ? error.message : "The serving schedule couldn't be read.";
  }
  const log: (typeof outboundMessages.$inferSelect)[] = await db
    .select()
    .from(outboundMessages)
    .where(inArray(outboundMessages.kind, [REMINDER, REPLY, "serving_test"]))
    .orderBy(desc(outboundMessages.id))
    .limit(60);
  return {
    on: await remindersOn(db, churchId),
    textingReady: messagingConfig.smsReady,
    monday,
    contacts: contacts.map(c => ({ id: c.id, name: c.name, alsoListedAs: c.alsoListedAs, phone: c.phone, agreedHow: c.agreedHow, agreedAt: c.agreedAt })),
    preview,
    missing,
    problem,
    log: log.map(l => ({ id: l.id, reply: l.kind === REPLY, name: l.subject ?? "Test", body: l.body, at: l.sentAt ?? l.createdAt, sent: Boolean(l.sentAt), error: l.lastError })),
  };
}
