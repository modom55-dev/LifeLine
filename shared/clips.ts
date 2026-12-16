import { z } from "zod";

/** One short moment from a church YouTube video: which video, and where to start and stop. */
export type Clip = { videoId: string; startAt: number; endAt: number; title: string; day: number };
export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MAX_CLIP_SECONDS = 300;

const GLORY = "eUHfDhMNcFE";
const PASSION = "HhRUHRPJhp4";
const POURING = "mBOOIEudKU8";
/**
 * Used until a leader saves a list. Wednesday and Friday come from Tuesday's and Thursday's Morning Manna;
 * the other days come from Sunday services.
 */
export const STARTER_CLIPS: Clip[] = [
  { day: 1, videoId: GLORY, startAt: 2707, endAt: 2798, title: "The Seed in Your Hand" },
  { day: 2, videoId: GLORY, startAt: 3037, endAt: 3108, title: "Only God Can Make You New" },
  { day: 3, videoId: PASSION, startAt: 708, endAt: 784, title: "Passion Is Fuel, Not Direction" },
  { day: 3, videoId: PASSION, startAt: 1169, endAt: 1230, title: "Close Some Windows" },
  { day: 3, videoId: PASSION, startAt: 1001, endAt: 1069, title: "Not Everything Is Your Assignment" },
  { day: 3, videoId: PASSION, startAt: 1869, endAt: 1971, title: "Who Does He Think He Is?" },
  { day: 3, videoId: PASSION, startAt: 2162, endAt: 2203, title: "Five-Star Ministry" },
  { day: 4, videoId: GLORY, startAt: 3749, endAt: 3839, title: "Don’t Abandon the Process" },
  { day: 5, videoId: POURING, startAt: 1232, endAt: 1281, title: "A River, Not a Reservoir" },
  { day: 5, videoId: POURING, startAt: 1051, endAt: 1101, title: "What Good Is Your Purpose?" },
  { day: 6, videoId: "TMUiL7zgtp4", startAt: 2459, endAt: 2501, title: "Honor Carries Weight" },
  { day: 0, videoId: GLORY, startAt: 3662, endAt: 3711, title: "Caterpillar to Butterfly" },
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

export const dayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const FIRST_MONDAY = Date.UTC(2026, 11, 14);
/** The video for that date: the ones set for its weekday take turns, week by week. `date` is the date at the church. */
export function clipFor(clips: Clip[], date: string): Clip | undefined {
  const pool = clips.filter(c => c.day === dayOf(date));
  // A day with none of its own borrows from the whole list, so the front page is never empty.
  const list = pool.length ? pool : clips;
  const days = Math.floor((Date.parse(`${date}T00:00:00Z`) - FIRST_MONDAY) / 86_400_000);
  const turn = pool.length ? Math.floor(days / 7) : days;
  return list[((turn % list.length) + list.length) % list.length];
}

export const clipsInput = z.object({
  clips: z
    .array(
      z
        .object({
          videoId: z.string().regex(/^[\w-]{11}$/, "Paste a YouTube link."),
          startAt: z.number().int().min(0).max(43_200),
          endAt: z.number().int().min(1).max(43_200),
          day: z.number().int().min(0).max(6),
          title: z.string().trim().min(2, "Give each video a title.").max(80),
        })
        .refine(c => c.endAt > c.startAt, "The stop time has to come after the start time.")
        .refine(c => c.endAt - c.startAt <= MAX_CLIP_SECONDS, "Keep each video to 5 minutes or less.")
    )
    .min(1, "Keep at least one video.")
    .max(52),
});
