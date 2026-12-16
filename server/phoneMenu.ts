import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { appSettings } from "../drizzle/schema";
import { ENV } from "./_core/env";
import { churchClock } from "./messaging";

/**
 * The church's phone menus, in Bishop Odom's recorded voice (client/public/phone).
 * Main number: 1 service times, 2 new or visiting, 3 prayer, 4 ministries/events/giving, 5 funerals or office.
 * Prayer line: 1 prayer, 2 a death in the family or urgent need, 3 church office.
 * Prayer goes to one person, everything else to another; the owner chooses who in LifeLine.
 */
export type Desk = "prayer" | "office";
export type Person = { name: string; phone: string };
export type Step =
  | { do: "menu" }
  | { do: "times" }
  | { do: "record"; desk: Desk; note: string; say: "prayer-message" | "leave-message" }
  | { do: "ring"; note: string };

const OFFICE = "Church office";
export const MAIN_MENU: Record<string, Step> = {
  "1": { do: "times" },
  "2": { do: "record", desk: "office", note: "New or planning a visit", say: "leave-message" },
  "3": { do: "record", desk: "prayer", note: "Prayer request", say: "prayer-message" },
  "4": { do: "record", desk: "office", note: "Ministries, events or giving", say: "leave-message" },
  "5": { do: "ring", note: "Funeral or church office" },
  // No choice made, or 0.
  "0": { do: "record", desk: "office", note: "General message", say: "leave-message" },
};
export const PRAYER_MENU: Record<string, Step> = {
  "1": { do: "record", desk: "prayer", note: "Prayer request", say: "prayer-message" },
  "2": { do: "ring", note: "URGENT: death in the family or urgent need" },
  "3": { do: "ring", note: OFFICE },
};

/** The office phone rings daily, 9 AM to 7 PM church time; otherwise callers leave a message. */
export const officeOpen = (now = new Date()) => {
  const { hour } = churchClock(now);
  return hour >= 9 && hour < 19;
};

export const personInput = z.object({
  desk: z.enum(["prayer", "office"]),
  name: z.string().trim().min(2, "Enter a name.").max(80),
  phone: z.string().max(40),
});
const key = (desk: Desk) => `phoneDesk:${desk}`;
export async function deskPerson(db: any, desk: Desk): Promise<Person | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.name, key(desk))).limit(1);
  try {
    return row ? (JSON.parse(row.value) as Person) : null;
  } catch {
    return null;
  }
}
export async function setDeskPerson(db: any, desk: Desk, person: Person) {
  const value = JSON.stringify(person);
  await db.insert(appSettings).values({ name: key(desk), value }).onDuplicateKeyUpdate({ set: { value } });
}

// ---- A private link to one voicemail, so a leader can listen from the text without signing in ----

const LINK_DAYS = 14;
const sign = (id: number, until: number) => crypto.createHmac("sha256", ENV.cookieSecret || "lifeline-phone").update(`voicemail:${id}:${until}`).digest("hex").slice(0, 32);
export function listenToken(id: number, now = Date.now()) {
  const until = Math.floor(now / 86400000) + LINK_DAYS;
  return `${id}-${until}-${sign(id, until)}`;
}
export function messageFromToken(token: string, now = Date.now()) {
  const m = /^(\d{1,9})-(\d{1,6})-([a-f0-9]{32})$/.exec(token);
  if (!m || Number(m[2]) < Math.floor(now / 86400000)) return null;
  const good = sign(Number(m[1]), Number(m[2]));
  return crypto.timingSafeEqual(Buffer.from(good), Buffer.from(m[3])) ? Number(m[1]) : null;
}
export const listenLink = (id: number) => `${ENV.appUrl}/listen/${listenToken(id)}`;
