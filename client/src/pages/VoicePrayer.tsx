import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";
import { ArrowLeft, FileAudio, HandHeart, Loader2, MessageSquareText, Mic, RotateCcw, Send, Square, Trash2 } from "lucide-react";
import { trpc } from "@/lib/trpc";
import Brand from "@/components/Brand";
import { useTextSize } from "@/components/TextSize";
import { LoadingState, ErrorState } from "./Access";
import { prayerText } from "./ChurchTexts";

const day = (d: Date | string) => new Date(d).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const source = (id: number) => `/api/voice-prayer/${id}`;

/** What the church family opens from the text: the newest prayer first, with a big player. */
export function VoicePrayerPage() {
  useTextSize();
  const q = trpc.voice.list.useQuery();
  const [latest, ...earlier] = q.data?.items ?? [];
  return (
    <div className="member-page chat-page">
      <header className="member-header no-print">
        <Brand />
      </header>
      <main className="member-main">
        <span className="eyebrow">PRAYING TOGETHER</span>
        <h1 className="chat-title">Prayer with Bishop</h1>
        {q.isLoading ? (
          <LoadingState />
        ) : q.error ? (
          <ErrorState message={q.error.message} retry={() => q.refetch()} />
        ) : !latest ? (
          <section className="empty-state">
            <HandHeart size={30} />
            <p>The next prayer will be here soon.</p>
          </section>
        ) : (
          <>
            <section className="voice-latest">
              <h2>{latest.title}</h2>
              <p>
                {latest.speaker}
                <br />
                {day(latest.createdAt)}
              </p>
              <audio controls preload="metadata" src={source(latest.id)} aria-label={`Play ${latest.title}`} />
            </section>
            {earlier.length > 0 && <h2 className="voice-heading">Earlier prayers</h2>}
            {earlier.map(p => (
              <section key={p.id} className="chat-panel voice-earlier">
                <h3>{p.title}</h3>
                <p>
                  {p.speaker} · {day(p.createdAt)}
                </p>
                <audio controls preload="none" src={source(p.id)} aria-label={`Play ${p.title}`} />
              </section>
            ))}
          </>
        )}
        <p className="voice-ask">
          Need prayer?{" "}
          <a href="/c/wholelife#prayer-wall">Share a request on the Prayer Wall</a> or text{" "}
          <a href="sms:+18666557729">(866) 655-PRAY</a>.
        </p>
        <Link href="/c/wholelife" className="text-button chat-back">
          <ArrowLeft size={18} /> Go to the bulletin
        </Link>
      </main>
    </div>
  );
}

// iPhones can't all play WebM, so ask for MP4 sound first.
const TYPES = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm"];
const MAX_BYTES = 8 * 1024 * 1024;
const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
const titleToday = () => `${new Date().toLocaleDateString("en-US", { weekday: "long" })} Prayer`;

/** Leaders: record or pick a prayer, listen back, post it, then text the link. */
export function VoicePrayerAdmin() {
  const q = trpc.voice.admin.useQuery(undefined, { retry: false });
  const pilot = trpc.pilot.status.useQuery();
  const utils = trpc.useUtils();
  const refresh = () => utils.voice.invalidate();
  const fail = (e: { message: string }) => toast.error(e.message.startsWith("[") ? "Please check the title and recording." : e.message);
  const [title, setTitle] = useState(titleToday);
  const [speaker, setSpeaker] = useState("Bishop Michael H. Odom, Sr.");
  const [take, setTake] = useState<{ blob: Blob; url: string; seconds: number } | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [posted, setPosted] = useState(false);
  // "Text everyone when I post": starts unchecked every time, so practice never goes out.
  const [tell, setTell] = useState(false);
  const texts = trpc.texts.overview.useQuery(undefined, { retry: false });
  const people = texts.data?.groups.find(g => g.id === 0)?.people ?? 0;
  const sendText = trpc.texts.send.useMutation({
    onSuccess: r => {
      setPosted(false);
      toast.success(`Posted, and the text is on its way to ${r.people} ${r.people === 1 ? "person" : "people"}.`);
      utils.texts.invalidate();
    },
    onError: e => {
      toast.error(`The prayer is posted, but the text didn't go out. ${e.message.startsWith("[") ? "" : e.message}`);
      utils.texts.invalidate();
    },
  });
  const recorder = useRef<MediaRecorder | null>(null);
  const url = useRef("");
  const keep = (blob: Blob, seconds: number) => {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = blob.size ? URL.createObjectURL(blob) : "";
    setTake(blob.size ? { blob, url: url.current, seconds } : null);
    setPosted(false);
    setTell(false);
  };
  useEffect(
    () => () => {
      recorder.current?.stream.getTracks().forEach(t => t.stop());
      if (url.current) URL.revokeObjectURL(url.current);
    },
    []
  );
  useEffect(() => {
    if (!recording) return;
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 250);
    return () => clearInterval(timer);
  }, [recording]);
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = TYPES.find(t => MediaRecorder.isTypeSupported(t));
      const r = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
      const chunks: Blob[] = [];
      const began = Date.now();
      r.ondataavailable = e => e.data.size && chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        setRecording(false);
        keep(new Blob(chunks, { type: r.mimeType }), Math.round((Date.now() - began) / 1000));
      };
      recorder.current = r;
      setElapsed(0);
      setTake(null);
      setPosted(false);
      r.start();
      setRecording(true);
    } catch {
      toast.error("LifeLine can't use the microphone here. Allow it when your phone asks, or choose a voice memo below.");
    }
  };
  const save = trpc.voice.save.useMutation({
    onSuccess: async () => {
      const alsoText = tell;
      keep(new Blob(), 0);
      setPosted(true);
      if (alsoText) sendText.mutate({ body: prayerText(), groupId: 0, people });
      else toast.success("The prayer is posted.");
      await refresh();
    },
    onError: fail,
  });
  const remove = trpc.voice.remove.useMutation({ onSuccess: refresh, onError: fail });
  const setOpen = trpc.voice.setOpen.useMutation({ onSuccess: refresh, onError: fail });
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState message={q.error.message} retry={() => q.refetch()} />;
  const d = q.data!;
  const why = !texts.data?.approved
    ? "Ready once the church number is approved for texting."
    : !d.open
      ? "First open the prayers to everyone, below."
      : !people
        ? "Nobody has signed up for church texts yet."
        : "";
  const textsPage = pilot.data?.isOwner ? "/admin/texts?prayer=1" : "/texts?prayer=1";
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">PRAYING TOGETHER</span>
          <h1>Record a prayer</h1>
          <p>Record here or choose a voice memo. Listen first, then post it for the church family.</p>
        </div>
      </div>
      <section className="chat-panel voice-recorder">
        {recording ? (
          <>
            <p className="voice-clock" role="timer">
              {clock(elapsed)}
            </p>
            <button className="button primary voice-record on" onClick={() => recorder.current?.stop()}>
              <Square size={24} /> Stop
            </button>
            <p className="muted">Recording. Tap Stop when you're done.</p>
          </>
        ) : take ? (
          <form
            onSubmit={async e => {
              e.preventDefault();
              if (take.blob.size > MAX_BYTES) return toast.error("That recording is too long. Please keep it under about 15 minutes.");
              save.mutate({ title, speaker, seconds: take.seconds, audio: await toBase64(take.blob) });
            }}
          >
            <audio
              controls
              src={take.url}
              aria-label="Listen before posting"
              onLoadedMetadata={e => {
                const s = Math.round(e.currentTarget.duration);
                if (!take.seconds && Number.isFinite(s)) setTake({ ...take, seconds: s });
              }}
            />
            <label>
              Title
              <input value={title} onChange={e => setTitle(e.target.value)} required minLength={3} maxLength={120} />
            </label>
            <label>
              Who is praying
              <input value={speaker} onChange={e => setSpeaker(e.target.value)} required minLength={2} maxLength={120} />
            </label>
            <label className="voice-tell">
              <input type="checkbox" checked={tell && !why} disabled={Boolean(why)} onChange={e => setTell(e.target.checked)} />
              <span>
                <strong>Text everyone when I post</strong>
                <br />
                {why || `${people} ${people === 1 ? "person gets" : "people get"} the link. Leave this off when you're practicing.`}
              </span>
            </label>
            <div className="voice-buttons">
              <button className="button primary" disabled={save.isPending}>
                {save.isPending ? <Loader2 className="spin" size={18} /> : <Send size={18} />} {tell && !why ? "Post and text everyone" : "Post this prayer"}
              </button>
              <button type="button" className="button secondary" disabled={save.isPending} onClick={() => keep(new Blob(), 0)}>
                <RotateCcw size={17} /> Start over
              </button>
            </div>
          </form>
        ) : (
          <>
            <button className="button primary voice-record" onClick={start}>
              <Mic size={26} /> Record
            </button>
            <label className="button secondary voice-file">
              <FileAudio size={18} /> Choose a voice memo
              <input
                type="file"
                accept="audio/*,.m4a,.mp3"
                onChange={e => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) keep(file, 0);
                }}
              />
            </label>
          </>
        )}
        {posted && (
          <a className="button secondary" href={textsPage}>
            <MessageSquareText size={18} /> Next: text everyone the link
          </a>
        )}
      </section>
      <section className="chat-panel">
        <h2>{d.open ? "The church family can listen" : "Only leaders can see this"}</h2>
        <p>
          {d.open ? (
            <>
              People listen at <a href="/c/wholelife/prayer">{`${window.location.host}/c/wholelife/prayer`}</a>
            </>
          ) : (
            "Post a prayer and try it out. When you're happy with it, open it to everyone."
          )}
        </p>
        {d.isOwner && (
          <button
            className={`button ${d.open ? "secondary" : "primary"}`}
            disabled={setOpen.isPending}
            onClick={() => (d.open || window.confirm("Let everyone with LifeLine hear the posted prayers?")) && setOpen.mutate({ open: !d.open })}
          >
            {d.open ? "Close it" : "Open to everyone"}
          </button>
        )}
      </section>
      <section className="chat-panel">
        <h2>Posted prayers ({d.items.length})</h2>
        {d.items.map(p => (
          <div key={p.id} className="chat-admin-person">
            <span>
              <strong>{p.title}</strong>
              <small>
                {" "}
                · {p.speaker} · {day(p.createdAt)}
                {p.seconds > 0 && ` · ${clock(p.seconds)}`}
              </small>
            </span>
            <button className="icon-button" aria-label={`Delete ${p.title}`} disabled={remove.isPending} onClick={() => window.confirm(`Delete "${p.title}"? This can't be undone.`) && remove.mutate({ id: p.id })}>
              <Trash2 size={17} />
            </button>
          </div>
        ))}
      </section>
    </>
  );
}
