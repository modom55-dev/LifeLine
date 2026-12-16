import { useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Check, Eye, Plus, Trash2 } from "lucide-react";
import { clipFor, dayOf, DAYS, MAX_CLIP_SECONDS, toClock, toSeconds, youtubeId, type Clip } from "@shared/clips";
import { churchToday } from "@shared/events";
import { trpc } from "@/lib/trpc";
import { ErrorState, LoadingState } from "./Access";

type Draft = { day: number; link: string; start: string; stop: string; title: string };
/** Monday first, the way the week runs on the page. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const draftOf = (c: Clip): Draft => ({ day: c.day, link: `https://youtu.be/${c.videoId}`, start: toClock(c.startAt), stop: toClock(c.endAt), title: c.title });

/** Leaders choose the short videos. The owner turns the new front page on or off. */
export function FrontPageAdmin() {
  const q = trpc.front.admin.useQuery(undefined, { retry: false, refetchOnWindowFocus: false });
  if (q.isLoading) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState message={q.error?.message ?? "Please try again."} retry={() => q.refetch()} />;
  return (
    <>
      <h1 className="chat-title">Front page</h1>
      {q.data.isOwner && <Switch on={q.data.on} />}
      <ClipEditor key={q.dataUpdatedAt} clips={q.data.clips} />
    </>
  );
}

function Switch({ on }: { on: boolean }) {
  const utils = trpc.useUtils();
  const set = trpc.front.setOn.useMutation({
    onSuccess: () => utils.front.invalidate(),
    onError: e => toast.error(e.message),
  });
  return (
    <section className="chat-panel">
      <h2>New front page</h2>
      <p>{on ? "It’s on. Everyone sees the new front page." : "It’s off. Members still see the earlier front page."}</p>
      <div className="voice-buttons">
        <a href="/c/wholelife/preview" className="button secondary">
          <Eye size={18} /> See it
        </a>
        <button type="button" className={`button ${on ? "secondary" : "primary"}`} disabled={set.isPending} onClick={() => set.mutate({ on: !on })}>
          {on ? "Go back to the earlier page" : "Turn on for everyone"}
        </button>
      </div>
    </section>
  );
}

function ClipEditor({ clips }: { clips: Clip[] }) {
  const utils = trpc.useUtils();
  const [list, setList] = useState<Draft[]>(() => clips.map(draftOf));
  const today = churchToday();
  const now = clipFor(clips, today);
  const isNow = (d: Draft) => !!now && d.day === dayOf(today) && d.title === now.title && d.start === toClock(now.startAt);
  const save = trpc.front.saveClips.useMutation({
    onSuccess: () => {
      toast.success("Saved.");
      utils.front.invalidate();
    },
    onError: e => toast.error(e.message.startsWith("[") ? "Please check each video and try again." : e.message),
  });
  const edit = (i: number, change: Partial<Draft>) => setList(l => l.map((d, n) => (n === i ? { ...d, ...change } : d)));
  const move = (i: number, by: number) =>
    setList(l => {
      const next = [...l];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      return next;
    });
  const submit = () => {
    const ready: Clip[] = [];
    for (const [i, d] of list.entries()) {
      const name = d.title.trim() || `Video ${i + 1}`;
      const videoId = youtubeId(d.link);
      const startAt = toSeconds(d.start);
      const endAt = toSeconds(d.stop);
      if (d.title.trim().length < 2) return toast.error(`Video ${i + 1} needs a title.`);
      if (!videoId) return toast.error(`${name}: paste the video’s YouTube link.`);
      if (startAt === null || endAt === null) return toast.error(`${name}: write the times like 7:38.`);
      if (endAt <= startAt) return toast.error(`${name}: the stop time has to come after the start time.`);
      if (endAt - startAt > MAX_CLIP_SECONDS) return toast.error(`${name}: keep it to 5 minutes or less.`);
      ready.push({ day: d.day, videoId, startAt, endAt, title: d.title.trim() });
    }
    save.mutate({ clips: ready });
  };
  return (
    <section className="chat-panel clip-editor">
      <h2>Short videos</h2>
      <p>
        A new one plays each day. Put more than one on the same day and they take turns, week by week. Paste a link from
        the church YouTube channel, then say where the moment starts and stops.
      </p>
      {list.map((d, i) => (
        <fieldset key={i}>
          <legend>
            Video {i + 1}
            {isNow(d) && <span className="chat-new">Today</span>}
          </legend>
          <label>
            Day
            <select value={d.day} onChange={e => edit(i, { day: Number(e.target.value) })}>
              {WEEK.map(n => (
                <option key={n} value={n}>
                  {DAYS[n]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Title
            <input value={d.title} maxLength={80} onChange={e => edit(i, { title: e.target.value })} />
          </label>
          <label>
            YouTube link
            <input value={d.link} inputMode="url" autoCapitalize="none" onChange={e => edit(i, { link: e.target.value })} />
          </label>
          <div className="clip-times">
            <label>
              Starts at
              <input value={d.start} placeholder="7:38" onChange={e => edit(i, { start: e.target.value })} />
            </label>
            <label>
              Stops at
              <input value={d.stop} placeholder="9:33" onChange={e => edit(i, { stop: e.target.value })} />
            </label>
          </div>
          <div className="clip-tools">
            <button type="button" className="text-button" disabled={i === 0} onClick={() => move(i, -1)}>
              <ArrowUp size={17} /> Up
            </button>
            <button type="button" className="text-button" disabled={i === list.length - 1} onClick={() => move(i, 1)}>
              <ArrowDown size={17} /> Down
            </button>
            <button type="button" className="text-button" disabled={list.length === 1} onClick={() => setList(l => l.filter((_, n) => n !== i))}>
              <Trash2 size={16} /> Remove
            </button>
          </div>
        </fieldset>
      ))}
      <div className="voice-buttons">
        <button type="button" className="button secondary" onClick={() => setList(l => [...l, { day: dayOf(today), link: "", start: "", stop: "", title: "" }])}>
          <Plus size={18} /> Add a video
        </button>
        <button type="button" className="button primary" disabled={save.isPending} onClick={submit}>
          <Check size={18} /> Save
        </button>
      </div>
    </section>
  );
}
