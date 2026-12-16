import { useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";
import { ArrowLeft, Check, Loader2, MessageSquareText, Send, Trash2, UserPlus } from "lucide-react";
import { formatDate } from "@shared/bulletin";
import { trpc } from "@/lib/trpc";
import Brand from "@/components/Brand";
import { useTextSize } from "@/components/TextSize";
import { LoadingState, ErrorState } from "./Access";

/** Public page where a volunteer agrees to get serving reminders by text. */
export function ServingJoinPage() {
  useTextSize();
  const [form, setForm] = useState({ name: "", phone: "", agree: false, website: "" });
  const join = trpc.serving.join.useMutation();
  return (
    <div className="member-page chat-page">
      <header className="member-header no-print">
        <Brand />
      </header>
      <main className="member-main">
        <Link href="/c/wholelife" className="text-button chat-back">
          <ArrowLeft size={18} /> Go to the bulletin
        </Link>
        <span className="eyebrow">SERVING TOGETHER</span>
        <h1 className="chat-title">Serving reminders by text</h1>
        {join.isSuccess ? (
          <section className="connection-done serving-done" role="status">
            <span className="connection-icon">
              <Check size={22} />
            </span>
            <h3>Thank you, {form.name.trim().split(" ")[0]}. You're signed up.</h3>
            <p>On weeks you're scheduled to serve, you'll get a text on Monday from (866) 655-7729.</p>
          </section>
        ) : (
          <form
            className="serving-form"
            onSubmit={e => {
              e.preventDefault();
              join.mutate({ ...form, agree: form.agree as true });
            }}
          >
            <p>For everyone who serves at WholeLife. Get one text on Monday when you're on that week's schedule.</p>
            <label>
              First and last name
              <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} required minLength={3} maxLength={120} autoComplete="name" />
            </label>
            <label>
              Cell phone
              <input type="tel" inputMode="tel" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} required maxLength={40} autoComplete="tel" />
            </label>
            <input className="hp-field" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={form.website} onChange={e => setForm(f => ({ ...f, website: e.target.value }))} />
            <label className="check-line big serving-agree">
              <input type="checkbox" checked={form.agree} onChange={e => setForm(f => ({ ...f, agree: e.target.checked }))} required />
              <span>
                I agree to get serving reminder texts from WholeLife Community Church at this number, from (866) 655-7729.
              </span>
            </label>
            <p className="fine-print">
              About 1 text a week when you're scheduled. Message and data rates may apply. Reply STOP to stop or HELP for
              help. Signing up is your choice and isn't required to serve. We don't sell or share your number. See our{" "}
              <a href="/privacy/">privacy policy</a> and{" "}
              <a href="https://www.wholelifechurch.org/sms-terms" target="_blank" rel="noopener noreferrer">
                text terms
              </a>
              .
            </p>
            {join.error && (
              <p className="connection-error" role="alert">
                {join.error.message.startsWith("[") ? "Please check your name and cell number, and check the box." : join.error.message}
              </p>
            )}
            <button className="button primary wide" disabled={join.isPending}>
              {join.isPending ? <Loader2 className="spin" size={18} /> : <MessageSquareText size={18} />} Sign me up
            </button>
          </form>
        )}
      </main>
    </div>
  );
}

const when = (d: Date | string) =>
  new Date(d).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const pretty = (p: string) => p.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
const blank = { name: "", phone: "", alsoListedAs: "" };

/** Leaders: who is signed up, what goes out Monday, and the replies. */
export function ServingAdmin() {
  const q = trpc.serving.overview.useQuery(undefined, { retry: false, refetchInterval: 60_000 });
  const utils = trpc.useUtils();
  const refresh = () => utils.serving.overview.invalidate();
  const fail = (e: { message: string }) => toast.error(e.message.startsWith("[") ? "Check the name and the 10-digit cell number." : e.message);
  const [form, setForm] = useState(blank);
  const setOn = trpc.serving.setOn.useMutation({ onSuccess: refresh, onError: fail });
  const remove = trpc.serving.remove.useMutation({ onSuccess: refresh, onError: fail });
  const test = trpc.serving.test.useMutation({ onSuccess: () => toast.success("Test text is on its way."), onError: fail });
  const save = trpc.serving.save.useMutation({
    onSuccess: async () => {
      setForm(blank);
      toast.success("Saved");
      await refresh();
    },
    onError: fail,
  });
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState message={q.error.message} retry={() => q.refetch()} />;
  const d = q.data!;
  const joinLink = `${window.location.origin}/c/wholelife/serving`;
  const replies = d.log.filter(l => l.reply);
  const sends = d.log.filter(l => !l.reply);
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">SERVING TOGETHER</span>
          <h1>Serving reminders</h1>
          <p>
            Texts go out Mondays at 9 AM from (866) 655-7729 to people on the serving schedule who agreed to get them.
            Replies go to the church office.
          </p>
        </div>
      </div>
      <section className="chat-panel">
        <h2>{d.on ? "Reminders are on" : "Reminders are off"}</h2>
        <p>{d.on ? "LifeLine sends them by itself every Monday." : "Nothing is texted until the church owner turns them on."}</p>
        {!d.textingReady && <p className="connection-error">Texting isn't connected to LifeLine yet.</p>}
        {d.isOwner && (
          <button
            className={`button ${d.on ? "secondary" : "primary"}`}
            disabled={setOn.isPending}
            onClick={() => (d.on || window.confirm("Turn on Monday texts from the church number?")) && setOn.mutate({ on: !d.on })}
          >
            {d.on ? "Turn off" : "Turn on"}
          </button>
        )}
      </section>
      <section className="chat-panel">
        <h2>Week of {formatDate(d.monday)}</h2>
        {d.problem ? (
          <p className="connection-error">{d.problem}</p>
        ) : (
          <>
            <p>
              {d.preview.length} will be texted. {d.missing.length} on the schedule {d.missing.length === 1 ? "isn't" : "aren't"} signed up.
            </p>
            {d.preview.map(p => (
              <details key={p.phoneName} className="serving-item">
                <summary>{p.phoneName}</summary>
                <p>{p.text}</p>
              </details>
            ))}
            {d.missing.length > 0 && (
              <>
                <h3>Not signed up</h3>
                <ul className="serving-missing">
                  {d.missing.map(m => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </section>
      <section className="chat-panel">
        <h2>Replies ({replies.length})</h2>
        {replies.length === 0 && <p className="muted">No replies yet.</p>}
        {replies.map(r => (
          <div key={r.id} className="serving-item">
            <small>{when(r.at)}</small>
            <p>{r.body}</p>
          </div>
        ))}
      </section>
      <section className="chat-panel">
        <h2>Signed up ({d.contacts.length})</h2>
        <p>
          Volunteers sign up at <a href={joinLink}>{joinLink.replace(/^https?:\/\//, "")}</a>
        </p>
        {d.contacts.map(c => (
          <div key={c.id} className="chat-admin-person">
            <span>
              <strong>{c.name}</strong> {pretty(c.phone)}
              {c.alsoListedAs && <small> · also {c.alsoListedAs}</small>}
              <small> · {c.agreedHow === "web" ? "signed up" : "agreed in person"} {new Date(c.agreedAt).toLocaleDateString("en-US")}</small>
            </span>
            <span className="chat-admin-tools">
              <button className="button secondary" disabled={test.isPending} onClick={() => window.confirm(`Send a test text to ${c.name}?`) && test.mutate({ id: c.id })}>
                <Send size={15} /> Test
              </button>
              <button className="icon-button" aria-label={`Remove ${c.name}`} disabled={remove.isPending} onClick={() => window.confirm(`Stop reminders for ${c.name}?`) && remove.mutate({ id: c.id })}>
                <Trash2 size={17} />
              </button>
            </span>
          </div>
        ))}
        <h3>Add or correct someone who agreed in person</h3>
        <form
          onSubmit={e => {
            e.preventDefault();
            save.mutate(form);
          }}
        >
          <label>
            Name
            <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} required maxLength={120} />
          </label>
          <label>
            Cell phone
            <input type="tel" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} required maxLength={40} />
          </label>
          <label>
            Other names on the schedule, with commas between (optional)
            <input value={form.alsoListedAs} onChange={e => setForm(f => ({ ...f, alsoListedAs: e.target.value }))} maxLength={200} />
          </label>
          <button className="button primary" disabled={save.isPending}>
            <UserPlus size={16} /> They agreed. Save
          </button>
        </form>
      </section>
      {sends.length > 0 && (
        <section className="chat-panel">
          <h2>Recent texts</h2>
          {sends.map(s => (
            <div key={s.id} className="serving-item">
              <strong>{s.name}</strong> <small>{s.sent ? `sent ${when(s.at)}` : s.error?.includes("21610") ? "not sent: they replied STOP" : s.error ? `not sent yet: ${s.error}` : "waiting to send"}</small>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
