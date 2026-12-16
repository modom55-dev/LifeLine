import { z } from "zod";

/** One short moment from a church YouTube video: which video, and where to start and stop. */
export type Clip = { videoId: string; startAt: number; endAt: number; title: string };
export const MAX_CLIP_SECONDS = 300;

/** Used until a leader saves a list. All from Bishop Odom's Dwell teaching series. */
export const STARTER_CLIPS: Clip[] = [
  { videoId: "TCW18qQsnV8", startAt: 458, endAt: 573, title: "Stay Connected" },
  { videoId: "JbpG5zwv1O0", startAt: 562, endAt: 617, title: "When Your House Is Shaking" },
  { videoId: "DGBPmxAJk38", startAt: 571, endAt: 658, title: "Open It Today" },
  { videoId: "5J6dAIN5Di0", startAt: 521, endAt: 620, title: "Devoted to Each Other" },
  { videoId: "TCW18qQsnV8", startAt: 576, endAt: 681, title: "Come and Remain" },
  { videoId: "JbpG5zwv1O0", startAt: 366, endAt: 441, title: "What Are You Building On?" },
];

/** The video's code from any YouTube link people copy, or null. */
export function youtubeId(link: string) {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m)\./, "");
  const id =
    host === "youtu.be"
      ? url.pathname.slice(1)
      : host === "youtube.com"
        ? (url.searchParams.get("v") ?? /^\/(?:shorts|live|embed)\/([^/]+)/.exec(url.pathname)?.[1])
        : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/** "7:38" or "1:08:08" to seconds, or null. */
export function toSeconds(text: string) {
  if (!/^\d{1,2}(:[0-5]\d){1,2}$/.test(text.trim())) return null;
  return text.trim().split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
}
export function toClock(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

const FIRST_MONDAY = Date.UTC(2026, 11, 14);
/** A new moment every Monday, then back to the first. `today` is the date at the church. */
export function clipIndex(count: number, today: string) {
  const weeks = Math.floor((Date.parse(`${today}T00:00:00Z`) - FIRST_MONDAY) / (7 * 86_400_000));
  return ((weeks % count) + count) % count;
}

export const clipsInput = z.object({
  clips: z
    .array(
      z
        .object({
          videoId: z.string().regex(/^[\w-]{11}$/, "Paste a YouTube link."),
          startAt: z.number().int().min(0).max(43_200),
          endAt: z.number().int().min(1).max(43_200),
          title: z.string().trim().min(2, "Give each video a title.").max(80),
        })
        .refine(c => c.endAt > c.startAt, "The stop time has to come after the start time.")
        .refine(c => c.endAt - c.startAt <= MAX_CLIP_SECONDS, "Keep each video to 5 minutes or less.")
    )
    .min(1, "Keep at least one video.")
    .max(52),
});
