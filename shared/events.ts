import type { Bulletin } from "./bulletin";
type Event = Bulletin["events"][number];

/** Stays the same from week to week even though the sheet renumbers events. */
export function eventKey(e: Pick<Event, "title" | "date">) {
  const slug = e.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${e.date}:${slug}`.slice(0, 190);
}

const ONLINE = /facebook|instagram|youtube|livestream|zoom|online/i;
const WEEKLY = /morning manna|bible study|bible class|corporate prayer|sunday worship/i;

/** Special, in-person events that haven't passed. Weekly and online gatherings don't need a head count. */
export function takesSignups(e: Event, today: string) {
  return e.date >= today && !ONLINE.test(e.location) && !WEEKLY.test(e.title);
}

/** YYYY-MM-DD at the church. */
export const churchToday = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
