import { and, eq } from "drizzle-orm";
import { CHURCH_SLUG } from "@shared/bulletin";
import { appSettings, churchBulletins, churches, outboundMessages } from "../drizzle/schema";
import { saveDraft } from "./church";
import { getDb } from "./db";
import { builtInDevotionalWeek, currentDevotional, devotionalDue } from "./devotional";
import { churchClock, deliverDueMessages, messagingConfig } from "./messaging";
import { sendServingReminders } from "./serving";
import { loadWeekFromSheet, upcomingSunday } from "./sheetImport";

const AUTOLOAD_KEY = "sheetAutoloadedFor";
const RETRY_MS = 30 * 60 * 1000;
let lastAutoloadAttempt = 0;

async function setting(db: any, name: string) {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.name, name)).limit(1);
  return row?.value as string | undefined;
}
async function putSetting(db: any, name: string, value: string) {
  await db
    .insert(appSettings)
    .values({ name, value })
    .onDuplicateKeyUpdate({ set: { value } });
}

/**
 * Friday from 1 PM (church time) through Saturday: load the upcoming Sunday's
 * tab into the draft once and publish it. Never overwrites a draft the
 * owner has already started for that Sunday. Publishes what it loads.
 */
export async function autoloadFromSheet(now = new Date()) {
  const clock = churchClock(now);
  const inWindow = (clock.weekday === 5 && clock.hour >= 13) || clock.weekday === 6;
  if (!inWindow || now.getTime() - lastAutoloadAttempt < RETRY_MS) return "skipped";
  const db = await getDb();
  if (!db) return "skipped";
  const sunday = upcomingSunday(now);
  if ((await setting(db, AUTOLOAD_KEY)) === sunday) return "done";
  const [church] = await db.select().from(churches).where(eq(churches.slug, CHURCH_SLUG)).limit(1);
  if (!church?.launchedAt) return "skipped";
  lastAutoloadAttempt = now.getTime();
  const [record] = await db
    .select()
    .from(churchBulletins)
    .where(eq(churchBulletins.churchId, church.id))
    .limit(1);
  if (!record) return "skipped";
  if (record.draft.serviceDate === sunday) {
    await putSetting(db, AUTOLOAD_KEY, sunday); // owner already working on it
    return "kept";
  }
  const { bulletin } = await loadWeekFromSheet(sunday);
  await saveDraft(db, church, bulletin, record.revision);
  // Publish it too (Bishop Odom, Dec 6 2026): the home page goes live on its own every Saturday.
  const [saved] = await db
    .select()
    .from(churchBulletins)
    .where(eq(churchBulletins.churchId, church.id))
    .limit(1);
  if (saved) {
    await db
      .update(churchBulletins)
      .set({ published: saved.draft, publishedAt: new Date(), revision: saved.revision + 1 })
      .where(and(eq(churchBulletins.churchId, church.id), eq(churchBulletins.revision, saved.revision)));
  }
  await putSetting(db, AUTOLOAD_KEY, sunday);
  console.log(`[worker] Loaded ${sunday} from the team sheet and published it.`);
  return "loaded";
}

const DEVOTIONAL_CHECK_KEY = "devotionalCheckedFor";
/** Sunday after 8 PM: if the new devotional isn't in, tell the team once by email. */
export async function checkDevotional(now = new Date()) {
  const due = devotionalDue(now);
  const fromSheet = await currentDevotional(now.getTime());
  if (!due) return "skipped";
  const db = await getDb();
  if (!db) return "skipped";
  if ((await setting(db, DEVOTIONAL_CHECK_KEY)) === due) return "done";
  const posted = [fromSheet?.weekOf ?? "", builtInDevotionalWeek()].some(w => w >= due);
  if (!posted && messagingConfig.alertEmails.length)
    await db.insert(outboundMessages).values(
      messagingConfig.alertEmails.map(recipient => ({
        channel: "email" as const,
        kind: "devotional_late",
        recipient,
        subject: "This week's devotional is not in LifeLine yet",
        body: `The devotional for the week of ${due} isn't in LifeLine. Members still see last week's. Check the "Devotional" tab of the WLCC Weekly Bulletin sheet; LifeLine posts it within a few minutes once the tab is complete.`,
        sendAfter: now,
        createdAt: now,
      }))
    );
  await putSetting(db, DEVOTIONAL_CHECK_KEY, due);
  return posted ? "posted" : "alerted";
}

let lastServingProblem = 0;
/** Monday serving texts. After a problem reading the schedule, waits 15 minutes before trying again. */
async function servingReminders(now = new Date()) {
  if (now.getTime() - lastServingProblem < 15 * 60 * 1000) return;
  const db = await getDb();
  if (!db) return;
  const [church] = await db.select().from(churches).where(eq(churches.slug, CHURCH_SLUG)).limit(1);
  if (!church?.launchedAt) return;
  try {
    await sendServingReminders(db, church.id, now);
  } catch (error) {
    lastServingProblem = now.getTime();
    throw error;
  }
}

export function startWorker() {
  // A long send can outlast a minute; never run two at once or people would be texted twice.
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await work();
    } finally {
      busy = false;
    }
  };
  const work = async () => {
    try {
      await deliverDueMessages();
    } catch (error) {
      console.error("[worker] delivery", error instanceof Error ? error.message : error);
    }
    try {
      await autoloadFromSheet();
    } catch (error) {
      console.error("[worker] sheet autoload", error instanceof Error ? error.message : error);
    }
    try {
      await checkDevotional();
    } catch (error) {
      console.error("[worker] devotional", error instanceof Error ? error.message : error);
    }
    try {
      await servingReminders();
    } catch (error) {
      console.error("[worker] serving reminders", error instanceof Error ? error.message : error);
    }
  };
  const timer = setInterval(tick, 60 * 1000);
  timer.unref();
  setTimeout(tick, 5000).unref();
}
