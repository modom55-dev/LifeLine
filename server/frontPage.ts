import { asc, eq } from "drizzle-orm";
import { appSettings, homeClips } from "../drizzle/schema";
import { STARTER_CLIPS, type Clip } from "../shared/clips";

/** The new front page: members keep the earlier one until the owner turns this on. */
type Db = any;
const onKey = (churchId: number) => `newFrontPage:${churchId}`;
export async function isOn(db: Db, churchId: number) {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.name, onKey(churchId))).limit(1);
  return row?.value === "yes";
}
export async function setOn(db: Db, churchId: number, on: boolean) {
  const value = on ? "yes" : "no";
  await db.insert(appSettings).values({ name: onKey(churchId), value }).onDuplicateKeyUpdate({ set: { value } });
}

export async function clips(db: Db, churchId: number): Promise<Clip[]> {
  const rows = await db
    .select({ videoId: homeClips.videoId, startAt: homeClips.startAt, endAt: homeClips.endAt, title: homeClips.title, day: homeClips.day })
    .from(homeClips)
    .where(eq(homeClips.churchId, churchId))
    .orderBy(asc(homeClips.position));
  return rows.length ? rows : STARTER_CLIPS;
}
export const saveClips = (db: Db, churchId: number, list: Clip[]) =>
  db.transaction(async (tx: Db) => {
    await tx.delete(homeClips).where(eq(homeClips.churchId, churchId));
    await tx.insert(homeClips).values(list.map((c, position) => ({ ...c, churchId, position })));
  });
