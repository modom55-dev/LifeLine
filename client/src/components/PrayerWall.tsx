import { useState } from "react";
import { Check, HandHeart, Loader2, LockKeyhole, Plus, Send } from "lucide-react";
import { trpc } from "@/lib/trpc";

const PRAYED_KEY = "lifeline:prayed";
function readPrayed(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(PRAYED_KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

const empty = { displayName: "", body: "", phone: "", audience: "wall" as "wall" | "leaders", website: "" };

function ShareForm({ onDone }: { onDone: () => void }) {
  const [form, setForm] = useState(empty);
  const submit = trpc.wall.submit.useMutation();
  const set = <K extends keyof typeof empty>(k: K, v: (typeof empty)[K]) => setForm(f => ({ ...f, [k]: v }));
  if (submit.isSuccess)
    return (
      <div className="connection-done" role="status">
        <span className="connection-icon">
          <Check size={22} />
        </span>
        <h3>We are praying with you.</h3>
        <p>
          {form.audience === "wall"
            ? "A church leader will review your request, and then it will show on the Prayer Wall."
            : "Your request went to our church leaders only. It will not show on the Prayer Wall."}
        </p>
        <button className="button secondary" onClick={onDone}>
          Done
        </button>
      </div>
    );
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        submit.mutate(form);
      }}
    >
      <label>
        How can we pray with you?
        <textarea
          value={form.body}
          onChange={e => set("body", e.target.value)}
          rows={5}
          minLength={5}
          maxLength={1000}
          required
        />
      </label>
      <fieldset className="wall-audience">
        <legend>Who should see it?</legend>
        <label className="check-line big">
          <input type="radio" name="audience" checked={form.audience === "wall"} onChange={() => set("audience", "wall")} />
          Our church family, on the Prayer Wall
        </label>
        <label className="check-line big">
          <input type="radio" name="audience" checked={form.audience === "leaders"} onChange={() => set("audience", "leaders")} />
          Church leaders only
        </label>
      </fieldset>
      <label>
        <span>
          Your name <span className="optional">Optional</span>
        </span>
        <input value={form.displayName} onChange={e => set("displayName", e.target.value)} maxLength={80} autoComplete="name" />
      </label>
      <label>
        <span>
          Phone <span className="optional">Optional. Only leaders see this.</span>
        </span>
        <input type="tel" inputMode="tel" value={form.phone} onChange={e => set("phone", e.target.value)} maxLength={40} autoComplete="tel" />
      </label>
      <input
        className="hp-field"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        name="website"
        value={form.website}
        onChange={e => set("website", e.target.value)}
      />
      {form.audience === "wall" && (
        <p className="fine-print">
          Anyone with the LifeLine link can read the Prayer Wall. If you're asking prayer for someone else, please
          leave out their full name and private details.
        </p>
      )}
      <p className="fine-print">In an emergency, call 911. If you are in crisis, call or text 988 any time.</p>
      {submit.error && (
        <p className="connection-error" role="alert">
          {submit.error.message}
        </p>
      )}
      <button className="button primary wide" disabled={submit.isPending}>
        {submit.isPending ? <Loader2 className="spin" size={17} /> : <Send size={17} />} Send my prayer request
      </button>
      <button type="button" className="text-button wall-cancel" onClick={onDone}>
        Cancel
      </button>
    </form>
  );
}

export default function PrayerWall() {
  const list = trpc.wall.list.useQuery();
  const utils = trpc.useUtils();
  const [writing, setWriting] = useState(false);
  const [all, setAll] = useState(false);
  const [prayed, setPrayed] = useState<number[]>(readPrayed);
  const pray = trpc.wall.pray.useMutation({ onSuccess: () => utils.wall.list.invalidate() });
  const items = list.data ?? [];
  const shown = all ? items : items.slice(0, 5);
  const tap = (id: number) => {
    const next = [...prayed, id].slice(-300);
    setPrayed(next);
    try {
      localStorage.setItem(PRAYED_KEY, JSON.stringify(next));
    } catch {
      /* the tap still counts */
    }
    pray.mutate({ id });
  };
  return (
    <section className="connection-card prayer-wall no-print" id="prayer-wall">
      <div className="connection-heading">
        <span className="connection-icon">
          <HandHeart size={22} />
        </span>
        <div>
          <span className="eyebrow">PRAYING TOGETHER</span>
          <h2>Prayer Wall</h2>
          <p>Share a request, or pray for someone in our church family.</p>
        </div>
      </div>
      {writing ? (
        <ShareForm onDone={() => setWriting(false)} />
      ) : (
        <>
          <button className="button primary wide wall-share" onClick={() => setWriting(true)}>
            <Plus size={18} /> Share a prayer request
          </button>
          {list.isLoading ? (
            <p className="muted">Loading prayer requests…</p>
          ) : list.error ? (
            <p className="muted">{list.error.message}</p>
          ) : items.length === 0 ? (
            <p className="muted">No requests yet. You can share the first one.</p>
          ) : (
            <div className="wall-list">
              {shown.map((i: any) => {
                const done = prayed.includes(i.id);
                return (
                  <article className="wall-item" key={i.id}>
                    <p>{i.body}</p>
                    <div className="wall-foot">
                      <strong>{i.displayName || "A WholeLife member"}</strong>
                      <button
                        type="button"
                        className={`button ${done ? "secondary" : "primary"} wall-pray`}
                        disabled={done}
                        onClick={() => tap(i.id)}
                      >
                        {done ? <Check size={18} /> : <HandHeart size={18} />}
                        {done ? "You prayed" : "I'm praying"}
                        {i.prayCount > 0 && <span className="wall-count">{i.prayCount}</span>}
                      </button>
                    </div>
                  </article>
                );
              })}
              {items.length > 5 && !all && (
                <button className="button secondary wide" onClick={() => setAll(true)}>
                  Show all {items.length} requests
                </button>
              )}
            </div>
          )}
          <p className="fine-print wall-private">
            <LockKeyhole size={14} /> Prefer to keep it private? Choose "Church leaders only," or text (866) 655-PRAY.
          </p>
        </>
      )}
    </section>
  );
}
