import { describe, expect, it } from "vitest";
import { clipFor, clipsInput, MAX_CLIP_SECONDS, STARTER_CLIPS, toClock, toSeconds, youtubeId } from "../shared/clips";

describe("daily videos", () => {
  const on = (date: string, clips = STARTER_CLIPS) => clipFor(clips, date)?.title;
  it("plays the video set for that day, and takes turns by week when a day has several", () => {
    expect(on("2026-12-14")).toBe("The Seed in Your Hand");
    expect(on("2026-12-16")).toBe("Passion Is Fuel, Not Direction");
    expect(on("2026-12-20")).toBe("Caterpillar to Butterfly");
    expect(on("2026-12-23")).toBe("Close Some Windows");
    expect(on("2027-01-20")).toBe("Passion Is Fuel, Not Direction");
    expect(on("2026-12-09")).toBe("Five-Star Ministry");
  });
  it("uses Morning Manna on Wednesday and Friday, and Sunday services the other days", () => {
    const manna = ["HhRUHRPJhp4", "mBOOIEudKU8"];
    for (let d = 14; d <= 20; d++) expect(manna.includes(clipFor(STARTER_CLIPS, `2026-12-${d}`)!.videoId)).toBe(d === 16 || d === 18);
  });
  it("still shows something on a day with no video, and nothing when the list is empty", () => {
    const one = STARTER_CLIPS.slice(0, 1);
    expect(on("2026-12-19", one)).toBe(one[0].title);
    expect(on("2026-12-19", [])).toBeUndefined();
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
    expect(clipsInput.safeParse({ clips: [{ ...c, day: 7 }] }).success).toBe(false);
    expect(clipsInput.safeParse({ clips: [] }).success).toBe(false);
  });
});
