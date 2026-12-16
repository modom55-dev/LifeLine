import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gte } from "drizzle-orm";
import { z } from "zod";
import type { Bulletin } from "@shared/bulletin";
import { churchToday, eventKey, takesSignups } from "@shared/events";
import { eventSignups } from "../drizzle/schema";

const token = z.string().regex(/^[a-f0-9]{48}$/);
export const signupInput = z.object({
  eventKey: z.string().min(12).max(190),
  name: z.string().trim().min(2, "Please tell us your name.").max(120),
  phone: z
    .string()
    .trim()
    .max(40)
    .refine(v => !v || /^[+()\d\s.-]{7,40}$/.test(v), "Enter a phone number, or leave it blank."),
  partySize: z.number().int().min(1).max(20),
  note: z.string().trim().max(300),
  /** Present when this phone is changing an earlier sign-up. */
  token: token.optional(),
  website: z.string().max(200).optional(),
});
export const cancelInput = z.object({ token });
export type SignupInput = z.infer<typeof signupInput>;
const hash = (t: string) => createHash("sha256").update(t).digest("hex");

/** Saves or updates a sign-up. Returns null when the event isn't in the live bulletin or doesn't take sign-ups. */
export async function saveSignup(
  db: any,
  churchId: number,
  bulletin: Bulletin | null | undefined,
  input: SignupInput,
  now = new Date()
) {
  const event = bulletin?.events.find(e => eventKey(e) === input.eventKey);
  if (!event || !takesSignups(event, churchToday(now))) return null;
  const details = {
    name: input.name,
    phone: input.phone || null,
    partySize: input.partySize,
    note: input.note || null,
  };
  if (input.token) {
    const mine = and(
      eq(eventSignups.tokenHash, hash(input.token)),
      eq(eventSignups.churchId, churchId),
      eq(eventSignups.eventKey, input.eventKey)
    );
    const [existing] = await db.select({ id: eventSignups.id }).from(eventSignups).where(mine).limit(1);
    if (existing) {
      await db.update(eventSignups).set(details).where(mine);
      return { token: input.token };
    }
  }
  const fresh = randomBytes(24).toString("hex");
  await db.insert(eventSignups).values({
    churchId,
    eventKey: input.eventKey,
    eventTitle: event.title,
    eventDate: event.date,
    ...details,
    tokenHash: hash(fresh),
    createdAt: now,
  });
  return { token: fresh };
}

export async function cancelSignup(db: any, churchId: number, t: string) {
  await db
    .delete(eventSignups)
    .where(and(eq(eventSignups.tokenHash, hash(t)), eq(eventSignups.churchId, churchId)));
}

/** Leaders' head count: events from the last 30 days on, soonest first. */
export async function signupsByEvent(db: any, churchId: number, now = new Date()) {
  const since = churchToday(new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000));
  const rows = await db
    .select()
    .from(eventSignups)
    .where(and(eq(eventSignups.churchId, churchId), gte(eventSignups.eventDate, since)))
    .orderBy(asc(eventSignups.eventDate), asc(eventSignups.name))
    .limit(3000);
  const groups = new Map<string, any>();
  for (const { tokenHash: _secret, ...r } of rows) {
    const g = groups.get(r.eventKey) ?? { key: r.eventKey, title: r.eventTitle, date: r.eventDate, people: 0, signups: [] };
    g.people += r.partySize;
    g.signups.push(r);
    groups.set(r.eventKey, g);
  }
  return Array.from(groups.values());
}

export async function removeSignup(db: any, churchId: number, id: number) {
  await db.delete(eventSignups).where(and(eq(eventSignups.id, id), eq(eventSignups.churchId, churchId)));
}
