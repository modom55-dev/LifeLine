import { and, desc, eq } from "drizzle-orm";
import type { Request, Response } from "express";
import { z } from "zod";
import { appSettings, voicePrayers } from "../drizzle/schema";

/**
 * Recorded prayers: a leader records in LifeLine (or picks a voice memo), and the church family
 * listens on /c/wholelife/prayer. Only leaders see the page until the owner opens it.
 */
type Db = any;
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;

/** Trust the bytes, not the file name. */
export function audioType(data: Buffer) {
  if (data.length < 12) return null;
  if (data.toString("latin1", 4, 8) === "ftyp") return "audio/mp4";
  if (data.readUInt32BE(0) === 0x1a45dfa3) return "audio/webm";
  if (data.toString("latin1", 0, 3) === "ID3" || (data[0] === 0xff && (data[1] & 0xe6) === 0xe2)) return "audio/mpeg";
  return null;
}
export const saveInput = z.object({
  title: z.string().trim().min(3, "Give the prayer a title.").max(120),
  speaker: z.string().trim().min(2, "Who is praying?").max(120),
  seconds: z.number().int().min(0).max(3600),
  audio: z.string().min(100, "Record or choose a prayer first.").max(Math.ceil((MAX_AUDIO_BYTES * 4) / 3) + 4, "That recording is too long."),
});

const openKey = (churchId: number) => `voicePrayerOpen:${churchId}`;
export async function isOpen(db: Db, churchId: number) {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.name, openKey(churchId))).limit(1);
  return row?.value === "yes";
}
export async function setOpen(db: Db, churchId: number, open: boolean) {
  const value = open ? "yes" : "no";
  await db.insert(appSettings).values({ name: openKey(churchId), value }).onDuplicateKeyUpdate({ set: { value } });
}

export const list = (db: Db, churchId: number, limit = 12) =>
  db
    .select({ id: voicePrayers.id, title: voicePrayers.title, speaker: voicePrayers.speaker, seconds: voicePrayers.seconds, createdAt: voicePrayers.createdAt })
    .from(voicePrayers)
    .where(eq(voicePrayers.churchId, churchId))
    .orderBy(desc(voicePrayers.createdAt), desc(voicePrayers.id))
    .limit(limit) as Promise<{ id: number; title: string; speaker: string; seconds: number; createdAt: Date }[]>;

export async function save(db: Db, churchId: number, input: z.infer<typeof saveInput>, now = new Date()) {
  const data = Buffer.from(input.audio, "base64");
  const mime = data.length <= MAX_AUDIO_BYTES ? audioType(data) : null;
  if (!mime) return false;
  await db.insert(voicePrayers).values({ churchId, title: input.title, speaker: input.speaker, seconds: input.seconds, mime, data, createdAt: now });
  return true;
}
export const remove = (db: Db, churchId: number, id: number) =>
  db.delete(voicePrayers).where(and(eq(voicePrayers.id, id), eq(voicePrayers.churchId, churchId)));

/** iPhones only play sound that can be sent in pieces, so byte ranges are required. */
export async function stream(db: Db, churchId: number, id: number, req: Request, res: Response) {
  const [row] = await db
    .select({ mime: voicePrayers.mime, data: voicePrayers.data })
    .from(voicePrayers)
    .where(and(eq(voicePrayers.id, id), eq(voicePrayers.churchId, churchId)))
    .limit(1);
  if (!row) return res.status(404).end();
  const size = row.data.length;
  res.set({ "Content-Type": row.mime, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600" });
  res.removeHeader("Pragma");
  const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  if (!match || (!match[1] && !match[2])) return res.send(row.data);
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start > end || start >= size) return res.status(416).set("Content-Range", `bytes */${size}`).end();
  res.status(206).set("Content-Range", `bytes ${start}-${end}/${size}`);
  return res.end(row.data.subarray(start, end + 1));
}
