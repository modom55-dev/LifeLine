import { useState } from "react";
import { BellRing, Send, Smartphone, Loader2, Check, LogIn } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { startLogin } from "@/const";
import Brand from "@/components/Brand";
import { LoadingState, ErrorState } from "./Access";

const when = (d: Date | string) =>
  new Date(d).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** "Send an alert": a short notification to every phone with the LifeLine app. */
export default function Alerts() {
  const status = trpc.push.status.useQuery(undefined, { retry: false });
  const utils = trpc.useUtils();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [confirming, setConfirming] = useState(false);
  const send = trpc.push.send.useMutation({
    onSuccess: async r => {
      toast.success(`Alert sent to ${r.delivered} phone${r.delivered === 1 ? "" : "s"}.`);
      setTitle("");
      setBody("");
      setConfirming(false);
      await utils.push.status.invalidate();
    },
    onError: e => {
      toast.error(e.message);
      setConfirming(false);
    },
  });
  if (status.isLoading) return <LoadingState />;
  if (status.error)
    return <ErrorState message={status.error.message} retry={() => status.refetch()} />;
  const d = status.data!;
  const phones = d.devices.ios + d.devices.android;
  const ready = d.androidReady || d.iosReady;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">CHURCH ALERTS</span>
          <h1>Send an alert</h1>
          <p>
            A short message that pops up on every phone with the WholeLife Church app. Use it
            for service changes, weather closings and special reminders.
          </p>
        </div>
      </div>

      <div className="alert-stats">
        <span>
          <Smartphone size={18} /> {phones} phone{phones === 1 ? "" : "s"} signed up
          {phones ? ` (${d.devices.ios} iPhone, ${d.devices.android} Android)` : ""}
        </span>
        {!ready && (
          <span className="alert-setup">
            Alerts aren't switched on yet. The app-store setup has to finish first.
          </span>
        )}
      </div>

      <form
        className="alert-form"
        onSubmit={e => {
          e.preventDefault();
          setConfirming(true);
        }}
      >
        <label>
          Title <small>({title.length}/60)</small>
          <input
            value={title}
            maxLength={60}
            placeholder="Service moved to 12 noon"
            onChange={e => setTitle(e.target.value)}
            required
          />
        </label>
        <label>
          Message <small>({body.length}/200)</small>
          <textarea
            value={body}
            maxLength={200}
            rows={3}
            placeholder="Because of the snow, Sunday worship starts at 12:00 PM."
            onChange={e => setBody(e.target.value)}
            required
          />
        </label>

        <div className="alert-preview" aria-label="Preview">
          <BellRing size={20} />
          <div>
            <strong>{title || "Your title"}</strong>
            <p>{body || "Your message appears here."}</p>
          </div>
        </div>

        {confirming ? (
          <div className="alert-confirm" role="alertdialog" aria-label="Confirm alert">
            <p>
              Send this to <strong>{phones}</strong> phone{phones === 1 ? "" : "s"} now? It
              can't be taken back.
            </p>
            <div className="ad-report-actions">
              <button
                type="button"
                className="button primary"
                disabled={send.isPending}
                onClick={() => send.mutate({ title, body })}
              >
                {send.isPending ? <Loader2 size={16} className="spin" /> : <Check size={16} />} Yes,
                send it
              </button>
              <button type="button" className="button secondary" onClick={() => setConfirming(false)}>
                Not yet
              </button>
            </div>
          </div>
        ) : (
          <button
            type="submit"
            className="button primary"
            disabled={!ready || phones === 0 || title.trim().length < 2 || body.trim().length < 2}
          >
            <Send size={16} /> Send alert
          </button>
        )}
      </form>

      <h2 className="ad-admin-heading">Recent alerts</h2>
      {d.recent.length === 0 ? (
        <p className="muted">No alerts sent yet.</p>
      ) : (
        <div className="card-inbox">
          {d.recent.map((a: any) => (
            <article key={a.id} className="inbox-card">
              <div className="inbox-detail">
                <p className="inbox-tags">
                  <span className="inbox-when">
                    {when(a.createdAt)} · {a.sentBy}
                  </span>
                </p>
                <h3>{a.title}</h3>
                <p>{a.body}</p>
                <p className="fine-print">
                  Reached {a.delivered} phone{a.delivered === 1 ? "" : "s"}
                  {a.failed ? ` · ${a.failed} didn't go through` : ""}
                </p>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

/** Standalone /alerts page for approved senders who aren't the owner (e.g. the church administrator). */
export function AlertsPage() {
  const pilot = trpc.pilot.status.useQuery();
  if (pilot.isLoading) return <LoadingState />;
  const signedIn = pilot.data?.authenticated;
  return (
    <div className="member-page">
      <header className="member-header no-print">
        <Brand />
      </header>
      <main className="member-main alerts-standalone">
        {signedIn ? (
          <Alerts />
        ) : (
          <section className="empty-state">
            <h1>Church alerts</h1>
            <p>Sign in with your church Google account to send an alert.</p>
            <button className="button primary" onClick={() => startLogin()}>
              <LogIn size={17} /> Sign in with Google
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
