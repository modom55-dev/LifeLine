import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { addDays, churchClock } from "./messaging";
import { parseCsv, teamSheetId } from "./sheetImport";

/**
 * The weekly devotional, read straight from the "Devotional" tab of the team's
 * Weekly Bulletin sheet. No code change or deploy is needed to post a new week.
 * If the tab is missing, unfinished or older, members keep the last good one.
 */
export const DEVOTIONAL_TAB = "Devotional";
const TITLE = "wlcc weekly devotional";
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const need = (what: string) => z.string().min(1, `${what} is missing.`);

const devotionalSchema = z.object({
  weekOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  weekLabel: z.string(),
  sermonTitle: need("The sermon title"),
  scripture: need("The scripture"),
  preacher: z.string(),
  letter: z.object({ heading: need("The letter heading"), lines: z.array(z.string()).min(1, "The letter is missing.") }),
  days: z
    .array(
      z.object({
        date: z.string(),
        label: z.string(),
        title: need("A day's title"),
        verse: need("A day's verse"),
        reference: need("A day's reference"),
        thought: need("A day's thought"),
        pray: need("A day's prayer"),
        live: need("A day's Live It Today"),
        note: z.string().optional(),
      })
    )
    .length(6, "All six days, Monday to Saturday, are needed."),
  announcements: z.array(z.object({ title: z.string(), lines: z.array(z.string()) })),
  guestNote: z.string(),
  schedule: z.array(z.object({ when: z.string(), what: z.string() })),
});
export type Devotional = z.infer<typeof devotionalSchema>;

const clean = (v?: string) => (v ?? "").replace(/\r/g, "").trim();
const pretty = (date: string, o: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...o });

function isoMonday(value: string) {
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
  const parsed = iso ? new Date(`${iso}T12:00:00Z`) : new Date(`${value} 12:00 UTC`);
  if (Number.isNaN(parsed.getTime())) throw new Error("\"Week of\" must be a date.");
  if (parsed.getUTCDay() !== 1) throw new Error("\"Week of\" must be a Monday.");
  return parsed.toISOString().slice(0, 10);
}

/** Turns the tab's rows into a devotional. Throws with a plain-language reason if anything is missing. */
export function devotionalFromRows(rows: string[][]): Devotional {
  // Google returns the first tab when a tab name is missing, so insist on this tab's own title.
  if (!rows.slice(0, 3).some(r => clean(r[0]).toLowerCase() === TITLE))
    throw new Error(`The "${DEVOTIONAL_TAB}" tab wasn't found.`);
  const v: Record<string, string> = {};
  const lines: string[] = [];
  const days = new Map<string, string[]>();
  const announcements: Devotional["announcements"] = [];
  const schedule: Devotional["schedule"] = [];
  let section = "top";
  for (const raw of rows) {
    const c = Array.from({ length: 8 }, (_, i) => clean(raw[i]));
    const label = c[0].toLowerCase();
    if (label === "days" || label === "announcements" || label === "schedule") {
      section = label;
      continue;
    }
    if (!c[0]) continue;
    if (section === "top") {
      if (label === "letter line") c[1] && lines.push(c[1]);
      else v[label] = c[1];
    } else if (section === "days") {
      if (WEEKDAYS.includes(c[0])) days.set(c[0], c);
    } else if (section === "announcements") {
      if (label !== "title") announcements.push({ title: c[0], lines: c[1].split("\n").map(clean).filter(Boolean) });
    } else if (label !== "when") schedule.push({ when: c[0], what: c[1] });
  }
  const weekOf = isoMonday(v["week of"] ?? "");
  const parsed = devotionalSchema.safeParse({
    weekOf,
    weekLabel: `Week of ${pretty(weekOf, { month: "long", day: "numeric", year: "numeric" })}`,
    sermonTitle: v["sermon title"] ?? "",
    scripture: v["scripture"] ?? "",
    preacher: v["preacher"] ?? "",
    letter: { heading: v["letter heading"] ?? "", lines },
    days: WEEKDAYS.flatMap((name, i) => {
      const d = days.get(name);
      if (!d) return [];
      const date = addDays(weekOf, i);
      const [, title, verse, reference, thought, pray, live, note] = d;
      return [{
        date,
        label: `${name} · ${pretty(date, { month: "long", day: "numeric" })}`,
        title,
        verse: `"${verse.replace(/^["“”]+|["“”]+$/g, "")}"`,
        reference, thought, pray, live,
        ...(note ? { note } : {}),
      }];
    }),
    announcements,
    guestNote: v["guest note"] ?? "",
    schedule,
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "The devotional isn't complete.");
  return parsed.data;
}

async function fetchDevotional() {
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(teamSheetId())}/gviz/tq?tqx=out:csv&headers=0&sheet=${encodeURIComponent(DEVOTIONAL_TAB)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: "follow" });
  if (!response.ok || !(response.headers.get("content-type") ?? "").includes("csv"))
    throw new Error("The team sheet couldn't be opened.");
  return devotionalFromRows(parseCsv(await response.text()));
}

const REFRESH_MS = 5 * 60 * 1000;
let lastGood: Devotional | null = null;
let lastTry = 0;
let lastProblem = "";

/** The newest complete devotional from the sheet, or null. Checks the sheet at most every 5 minutes. */
export async function currentDevotional(now = Date.now()) {
  if (now - lastTry >= REFRESH_MS) {
    lastTry = now;
    try {
      const next = await fetchDevotional();
      if (!lastGood || next.weekOf >= lastGood.weekOf) lastGood = next;
      lastProblem = "";
    } catch (error) {
      const problem = error instanceof Error ? error.message : "unknown problem";
      if (problem !== lastProblem) console.warn(`[devotional] keeping the last good one: ${problem}`);
      lastProblem = problem;
    }
  }
  return lastGood;
}

/** From Sunday 8 PM through Monday: the Monday whose devotional should be posted. Otherwise null. */
export function devotionalDue(now = new Date()) {
  const clock = churchClock(now);
  if (clock.weekday === 0 && clock.hour >= 20) return addDays(clock.date, 1);
  if (clock.weekday === 1) return clock.date;
  return null;
}

/** Week of the devotional file shipped with the app ("" if there isn't one). */
export function builtInDevotionalWeek() {
  for (const dir of ["public", "../client/public"]) {
    try {
      const file = path.resolve(import.meta.dirname, dir, "devotional/devotional.json");
      return String(JSON.parse(fs.readFileSync(file, "utf8")).weekOf ?? "");
    } catch {
      /* try the next place */
    }
  }
  return "";
}
