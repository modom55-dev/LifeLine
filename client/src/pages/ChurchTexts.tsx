import { useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";
import { ArrowLeft, Check, Loader2, MessageSquareText, Send, Trash2, UserPlus } from "lucide-react";
import { countSegments, fullText } from "@shared/texts";
import { trpc } from "@/lib/trpc";
import Brand from "@/components/Brand";
import { useTextSize } from "@/components/TextSize";
import { LoadingState, ErrorState } from "./Access";

export const pretty = (p: string) => p.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
export const when = (d: Date | string) =>
  new Date(d).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Public page where someone agrees to get texts from the church. Each kind has its own unchecked box. */
export function TextsJoinPage() {
  useTextSize();
  const number = trpc.texts.number.useQuery();
  const [form, setForm] = useState({ name: "", phone: "", news: false, serving: false, website: "" });
  const join = trpc.texts.join.useMutation();
  const main = number.data?.number ? pretty(number.data.number) : "";
  const from = main ? ` from ${main}` : "";
  return (
    <div className="member-page chat-page">
      <header className="member-header no-print">
        <Brand />
      </header>
      <main className="member-main">
        <Link href="/c/wholelife" className="text-button chat-back">
          <ArrowLeft size={18} /> Go to the bulletin
        </Link>
        <span className="eyebrow">STAY CONNECTED</span>
        <h1 className="chat-title">Get texts from the church</h1>
        {join.isSuccess ? (
          <section className="connection-done serving-done" role="status">
            <span className="connection-icon">
              <Check size={22} />
            </span>
            <h3>Thank you, {form.name.trim().split(" ")[0]}. You're signed up.</h3>
            <p>
              {main && `Your texts will come from ${main}. Save it in your phone as WholeLife.`}
              {!number.data?.approved && " Texts start as soon as our new number is ready."}
            </p>
          </section>
        ) : (
          <form
            className="serving-form"
            onSubmit={e => {
              e.preventDefault();
              if (!form.news && !form.serving) return toast.error("Check at least one box to agree to the texts.");
              join.mutate(form);
            }}
          >
            <p>Choose the texts you'd like from WholeLife Community Church.</p>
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
              <input type="checkbox" checked={form.news} onChange={e => setForm(f => ({ ...f, news: e.target.checked }))} />
              <span>
                <strong>Church news and prayer.</strong> I agree to get texts from WholeLife Community Church{from} with
                service and event reminders, announcements, and links to recorded prayers.
              </span>
            </label>
            <label className="check-line big serving-agree">
              <input type="checkbox" checked={form.serving} onChange={e => setForm(f => ({ ...f, serving: e.target.checked }))} />
              <span>
                <strong>Serving reminders.</strong> I serve at WholeLife, and I agree to get a text{from} on Mondays when
                I'm on that week's schedule.
              </span>
            </label>
            <p className="fine-print">
              About 2 to 5 texts a week. Message and data rates may apply. Reply STOP to stop or HELP for help. Signing
              up is your choice and isn't required to attend or serve. We don't sell or share your number. See our{" "}
              <a href="/privacy/">privacy policy</a> and{" "}
              <a href="/text-terms/">text terms</a>
              .
            </p>
            {join.error && (
              <p className="connection-error" role="alert">
                {join.error.message.startsWith("[") ? "Please check your name and cell number." : join.error.message}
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

const blank = { name: "", phone: "", alsoListedAs: "", news: true, serving: false };
export const prayerText = () => {
  const day = new Date().toLocaleDateString("en-US", { weekday: "long" });
  return `Bishop's ${day} prayer is ready. Tap to listen: ${window.location.origin}/c/wholelife/prayer`;
};
/** Leaders: write a text to everyone or one group, see replies, and keep the list. */
export function TextsAdmin() {
  const q = trpc.texts.overview.useQuery(undefined, { retry: false, refetchInterval: 30_000 });
  const utils = trpc.useUtils();
  const refresh = () => utils.texts.invalidate();
  const fail = (e: { message: string }) => toast.error(e.message.startsWith("[") ? "Please check what you typed." : e.message);
  const [body, setBody] = useState(() => (new URLSearchParams(window.location.search).has("prayer") ? prayerText() : ""));
  const [groupId, setGroupId] = useState(0);
  const [form, setForm] = useState(blank);
  const [phone, setPhone] = useState("");
  const send = trpc.texts.send.useMutation({
    onSuccess: async r => {
      setBody("");
      toast.success(`On its way to ${r.people} ${r.people === 1 ? "person" : "people"}.`);
      await refresh();
    },
    onError: async e => {
      fail(e);
      await refresh();
    },
  });
  const remove = trpc.texts.remove.useMutation({ onSuccess: refresh, onError: fail });
  const test = trpc.texts.test.useMutation({ onSuccess: () => toast.success("Test text is on its way."), onError: fail });
  const setPrayerMenu = trpc.texts.setPrayerMenu.useMutation({ onSuccess: refresh, onError: fail });
  const setApproved = trpc.texts.setApproved.useMutation({ onSuccess: refresh, onError: fail });
  const setNumber = trpc.texts.setNumber.useMutation({ onSuccess: refresh, onError: fail });
  const save = trpc.texts.save.useMutation({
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
  const ready = d.approved && d.connected;
  const group = d.groups.find(g => g.id === groupId) ?? d.groups[0];
  const parts = body.trim() ? countSegments(fullText(body)) : 0;
  const cost = parts * group.people * d.price;
  const joinLink = `${window.location.origin}/c/wholelife/texts`;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">STAY CONNECTED</span>
          <h1>Church texts</h1>
          <p>Text everyone, or just one group. Only people who agreed to church news get these.</p>
        </div>
      </div>
      {!ready && (
        <section className="chat-panel texts-wait">
          <h2>Waiting for the new number</h2>
          <p>Texting stays off until the phone companies approve the church's number. People can sign up now.</p>
        </section>
      )}
      <section className="chat-panel">
        <h2>Write a text</h2>
        <form
          onSubmit={e => {
            e.preventDefault();
            const who = group.id ? group.name : "everyone";
            if (window.confirm(`Text ${who}? ${group.people} ${group.people === 1 ? "person" : "people"}, about $${cost.toFixed(2)}.\n\n${fullText(body)}`))
              send.mutate({ body, groupId: group.id, people: group.people });
          }}
        >
          <label>
            Send to
            <select value={group.id} onChange={e => setGroupId(Number(e.target.value))}>
              {d.groups.map(g => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.id ? `${g.people} of ${g.members} signed up` : `${g.people} signed up`})
                </option>
              ))}
            </select>
          </label>
          <label>
            Message
            <textarea rows={4} value={body} onChange={e => setBody(e.target.value)} maxLength={600} required minLength={5} />
          </label>
          <button type="button" className="text-button" onClick={() => setBody(prayerText())}>
            Use the prayer text
          </button>
          {body.trim() && (
            <div className="texts-preview">
              <small>They'll see:</small>
              <p>{fullText(body)}</p>
              <small>
                {parts === 1 ? "Short text" : `Long text (${parts} parts)`} · {group.people} {group.people === 1 ? "person" : "people"} · about ${cost.toFixed(2)}
              </small>
            </div>
          )}
          <button className="button primary" disabled={!ready || !group.people || send.isPending || parts > 4}>
            {send.isPending ? <Loader2 className="spin" size={17} /> : <Send size={17} />} Send
          </button>
        </form>
      </section>
      <section className="chat-panel">
        <h2>Replies ({d.replies.length})</h2>
        <p>Replies don't go to anyone's phone. People are told to message their team leader in LifeLine.</p>
        {!d.chatsOpen && <p className="connection-error">Group chats are still closed, so people can't message their leader there yet.</p>}
        {d.replies.map(r => (
          <div key={r.id} className="serving-item">
            <strong>{r.name || pretty(r.phone)}</strong> <small>{when(r.at)}</small>
            <p>{r.body}</p>
          </div>
        ))}
      </section>
      {d.sent.length > 0 && (
        <section className="chat-panel">
          <h2>Sent</h2>
          {d.sent.map(s => (
            <div key={`${s.at}${s.to}`} className="serving-item">
              <strong>{s.to}</strong>{" "}
              <small>
                {when(s.at)} · {s.sent} of {s.people} sent{s.failed ? ` · ${s.failed} couldn't be sent` : ""}
              </small>
              <p>{s.body}</p>
            </div>
          ))}
        </section>
      )}
      <section className="chat-panel">
        <h2>Signed up ({d.people.length})</h2>
        <p>
          People sign up at <a href={joinLink}>{joinLink.replace(/^https?:\/\//, "")}</a>
        </p>
        {d.people.map(c => (
          <div key={c.id} className="chat-admin-person">
            <span>
              <strong>{c.name}</strong> {pretty(c.phone)}
              {c.alsoListedAs && <small> · also {c.alsoListedAs}</small>}
              <small>
                {" "}
                · {[c.news && "news", c.serving && "serving"].filter(Boolean).join(" and ")} · {c.agreedHow === "web" ? "signed up" : "agreed in person"}{" "}
                {new Date(c.agreedAt).toLocaleDateString("en-US")}
              </small>
            </span>
            <span className="chat-admin-tools">
              {ready && (
                <button className="button secondary" disabled={test.isPending} onClick={() => window.confirm(`Send a test text to ${c.name}?`) && test.mutate({ id: c.id })}>
                  <Send size={15} /> Test
                </button>
              )}
              <button className="icon-button" aria-label={`Remove ${c.name}`} disabled={remove.isPending} onClick={() => window.confirm(`Take ${c.name} off the text list?`) && remove.mutate({ id: c.id })}>
                <Trash2 size={17} />
              </button>
            </span>
          </div>
        ))}
        <h3>Add or correct someone who agreed in person</h3>
        <form
          onSubmit={e => {
            e.preventDefault();
            if (!form.news && !form.serving) return toast.error("Check what they agreed to.");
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
            Other names on the serving schedule, with commas between (optional)
            <input value={form.alsoListedAs} onChange={e => setForm(f => ({ ...f, alsoListedAs: e.target.value }))} maxLength={200} />
          </label>
          <label className="check-line">
            <input type="checkbox" checked={form.news} onChange={e => setForm(f => ({ ...f, news: e.target.checked }))} /> Agreed to church news and prayer
          </label>
          <label className="check-line">
            <input type="checkbox" checked={form.serving} onChange={e => setForm(f => ({ ...f, serving: e.target.checked }))} /> Agreed to serving reminders
          </label>
          <button className="button primary" disabled={save.isPending}>
            <UserPlus size={16} /> They agreed. Save
          </button>
        </form>
      </section>
      {d.isOwner && (
        <section className="chat-panel">
          <h2>Church number</h2>
          <p>{d.number ? `${pretty(d.number)} answers calls now.` : "Not added yet."}</p>
          {d.number && (
            <button
              type="button"
              className={`button ${d.approved ? "secondary" : "primary"}`}
              disabled={setApproved.isPending}
              onClick={() => (d.approved || window.confirm("Only turn this on after Twilio says the number is approved for texting. Turn on texting?")) && setApproved.mutate({ approved: !d.approved })}
            >
              {d.approved ? "Turn texting off" : "Twilio approved it. Turn on texting"}
            </button>
          )}
          <form
            onSubmit={e => {
              e.preventDefault();
              setNumber.mutate({ phone });
              setPhone("");
            }}
          >
            <label>
              {d.number ? "Change the number" : "Add the number"}
              <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} required maxLength={40} />
            </label>
            <button className="button secondary" disabled={setNumber.isPending}>
              Save number
            </button>
          </form>
        </section>
      )}
      {d.isOwner && (
        <section className="chat-panel">
          <h2>Who gets phone messages</h2>
          <p>They get a text with a link to each voicemail. The church office phone also rings daily from 9 AM to 7 PM.</p>
          <DeskForm key={`p${d.desks.prayer?.phone}`} desk="prayer" label="Prayer requests" now={d.desks.prayer} onSaved={refresh} />
          <DeskForm key={`o${d.desks.office?.phone}`} desk="office" label="Funerals, visitors and church office" now={d.desks.office} onSaved={refresh} />
          <h3>Prayer line, (866) 655-PRAY</h3>
          <p>{d.prayerMenu ? "Plays Bishop's recorded menu." : "Still plays the first menu. Switch it after trying the church number."}</p>
          <button type="button" className={`button ${d.prayerMenu ? "secondary" : "primary"}`} disabled={setPrayerMenu.isPending} onClick={() => setPrayerMenu.mutate({ on: !d.prayerMenu })}>
            {d.prayerMenu ? "Go back to the first menu" : "Use the recorded menu"}
          </button>
        </section>
      )}
    </>
  );
}

function DeskForm({ desk, label, now, onSaved }: { desk: "prayer" | "office"; label: string; now: { name: string; phone: string } | null; onSaved: () => void }) {
  const [name, setName] = useState(now?.name ?? "");
  const [phone, setPhone] = useState(now ? pretty(now.phone) : "");
  const save = trpc.texts.setDesk.useMutation({
    onSuccess: () => {
      toast.success("Saved");
      onSaved();
    },
    onError: e => toast.error(e.message.startsWith("[") ? "Check the name and phone number." : e.message),
  });
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        save.mutate({ desk, name, phone });
      }}
    >
      <h3>{label}</h3>
      <label>
        Name
        <input value={name} onChange={e => setName(e.target.value)} required minLength={2} maxLength={80} aria-label={`${label}: name`} />
      </label>
      <label>
        Phone
        <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} required maxLength={40} aria-label={`${label}: phone`} />
      </label>
      <button className="button secondary" disabled={save.isPending}>
        Save
      </button>
    </form>
  );
}
