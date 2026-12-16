import { describe, expect, it } from "vitest";
import { clipIndex, clipsInput, MAX_CLIP_SECONDS, STARTER_CLIPS, toClock, toSeconds, youtubeId } from "../shared/clips";

describe("weekly videos", () => {
  it("changes every Monday and starts over after the last one", () => {
    const n = STARTER_CLIPS.length;
    expect(clipIndex(n, "2026-12-14")).toBe(0);
    expect(clipIndex(n, "2026-12-20")).toBe(0);
    expect(clipIndex(n, "2026-12-21")).toBe(1);
    expect(clipIndex(n, "2027-01-25")).toBe(0);
    expect(clipIndex(3, "2026-12-07")).toBe(2);
    expect(clipIndex(1, "2027-06-01")).toBe(0);
  });
  it("reads the links people copy from YouTube, and nothing else", () => {
    for (const link of ["https://youtu.be/TCW18qQsnV8?si=abc", "https://www.youtube.com/watch?v=TCW18qQsnV8&t=458s", "https://m.youtube.com/watch?v=TCW18qQsnV8", "https://youtube.com/live/TCW18qQsnV8", "https://www.youtube.com/shorts/TCW18qQsnV8"])
      expect(youtubeId(link)).toBe("TCW18qQsnV8");
    for (const link of ["", "TCW18qQsnV8", "https://vimeo.com/123", "https://youtube.com.evil.com/watch?v=TCW18qQsnV8", "https://www.youtube.com/@Wholelifechurch", "https://youtu.be/short"])
      expect(youtubeId(link)).toBeNull();
  });
  it("reads times the way YouTube shows them", () => {
    expect(toSeconds("7:38")).toBe(458);
    expect(toSeconds("1:08:08")).toBe(4088);
    expect(toClock(4088)).toBe("1:08:08");
    expect(toClock(458)).toBe("7:38");
    for (const bad of ["", "738", "7:99", "a:bc"]) expect(toSeconds(bad)).toBeNull();
  });
  it("accepts the starter list and refuses long or backwards videos", () => {
    expect(clipsInput.safeParse({ clips: STARTER_CLIPS }).success).toBe(true);
    const c = STARTER_CLIPS[0];
    expect(clipsInput.safeParse({ clips: [{ ...c, endAt: c.startAt }] }).success).toBe(false);
    expect(clipsInput.safeParse({ clips: [{ ...c, endAt: c.startAt + MAX_CLIP_SECONDS + 1 }] }).success).toBe(false);
    expect(clipsInput.safeParse({ clips: [{ ...c, videoId: '"><script>' }] }).success).toBe(false);
    expect(clipsInput.safeParse({ clips: [] }).success).toBe(false);
  });
});
