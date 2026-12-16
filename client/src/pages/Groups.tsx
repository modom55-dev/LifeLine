import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Link, useParams } from "wouter";
import { ArrowLeft, CalendarCheck, Check, ChevronRight, Flag, HandHelping, KeyRound, Loader2, LogIn, MessagesSquare, Send, Trash2, UserMinus, Users } from "lucide-react";
import { trpc } from "@/lib/trpc";
import Brand from "@/components/Brand";
import { useTextSize } from "@/components/TextSize";
import { LoadingState, ErrorState } from "./Access";

const HOME = "/c/wholelife";
const GROUPS = `${HOME}/groups`;
const when = (d: Date | string) => {
  const date = new Date(d);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString("en-US", today ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};
const initials = (name: string) =>
  name.split(" ").filter(w => /^[A-Za-z]/.test(w)).slice(0, 2).map(w => w[0].toUpperCase()).join("");

const READ_KEY = "lifeline:chat-read";
function readMarks(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(READ_KEY) || "{}") ?? {};
  } catch {
    return {};
  }
}
function markRead(groupId: number, messageId: number) {
  try {
    localStorage.setItem(READ_KEY, JSON.stringify({ ...readMarks(), [groupId]: messageId }));
  } catch {
    /* only the "new" dot depends on this */
  }
}

function Shell({ back, backLabel, children }: { back: string; backLabel: string; children: React.ReactNode }) {
  useTextSize();
  return (
    <div className="member-page chat-page">
      <header className="member-header no-print">
        <Brand />
      </header>
      <main className="member-main">
        <Link href={back} className="text-button chat-back">
          <ArrowLeft size={18} /> {backLabel}
        </Link>
        {children}
      </main>
    </div>
  );
}

function CodeForm() {
  const utils = trpc.useUtils();
  const [code, setCode] = useState("");
  const signIn = trpc.chat.signIn.useMutation({
    onSuccess: () => utils.chat.invalidate(),
    onError: e => toast.error(e.message),
  });
  return (
    <form
      className="checkin-card"
      onSubmit={e => {
        e.preventDefault();
        signIn.mutate({ code });
      }}
    >
      <KeyRound size={28} />
      <p>Group chats are for people serving in a ministry. Enter the 6-digit code your leader gave you. This phone will remember you.</p>
      <input
        className="checkin-pin"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={code}
        onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
        aria-label="6-digit code"
        placeholder="••••••"
      />
      <button className="button primary checkin-big" disabled={code.length !== 6 || signIn.isPending}>
        {signIn.isPending ? <Loader2 className="spin" size={20} /> : <LogIn size={20} />} Continue
      </button>
      <p className="fine-print">Don't have a code? Ask your ministry leader.</p>
    </form>
  );
}

/** Shows children only to someone who may use the chats. */
function Gate({ children }: { children: (me: { state: string; name: string }) => React.ReactNode }) {
  const me = trpc.chat.me.useQuery(undefined, { retry: false });
  if (me.isLoading) return <LoadingState />;
  if (me.error) return <ErrorState message={me.error.message} retry={() => me.refetch()} />;
  if (me.data!.state === "signin") return <CodeForm />;
  if (me.data!.state === "closed")
    return (
      <section className="empty-state">
        <MessagesSquare size={30} />
        <h2>Group chats are coming soon.</h2>
        <p>Your ministry leader will let you know when they open.</p>
      </section>
    );
  return <>{children(me.data!)}</>;
}

export function GroupsPage() {
  return (
    <Shell back={HOME} backLabel="Back to the bulletin">
      <span className="eyebrow">SERVING TOGETHER</span>
      <h1 className="chat-title">Group chats</h1>
      <Gate>{me => <GroupList me={me} />}</Gate>
    </Shell>
  );
}
function GroupList({ me }: { me: { state: string; name: string } }) {
  const q = trpc.chat.groups.useQuery(undefined, { refetchInterval: 30_000 });
  const utils = trpc.useUtils();
  const signOut = trpc.chat.signOut.useMutation({ onSuccess: () => utils.chat.invalidate() });
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState message={q.error.message} retry={() => q.refetch()} />;
  const read = readMarks();
  return (
    <>
      <p className="muted">Share your availability and cover for each other.</p>
      {me.state === "owner" && (
        <Link href="/admin/groups" className="button secondary chat-manage">
          <Users size={18} /> Manage people and codes
        </Link>
      )}
      <div className="chat-list">
        {(q.data ?? []).map(g => (
          <Link key={g.id} href={`${GROUPS}/${g.id}`} className="chat-row">
            <span className="chat-avatar" aria-hidden>
              {initials(g.name.replace(/^The /, ""))}
            </span>
            <span className="chat-row-text">
              <strong>{g.name}</strong>
              <small>{g.last ? `${g.last.authorName}: ${g.last.body}` : g.description}</small>
              <small className="chat-count">
                {g.members} {g.members === 1 ? "person" : "people"}
              </small>
            </span>
            {g.last && g.last.id > (read[g.id] ?? 0) && <span className="chat-new">New</span>}
            <ChevronRight size={20} aria-hidden />
          </Link>
        ))}
      </div>
      {q.data?.length === 0 && <p className="muted">You haven't been added to a group yet. Ask your ministry leader.</p>}
      {me.state === "member" && (
        <button className="text-button checkin-switch" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
          Not {me.name.split(" ")[0]}? Use a different code
        </button>
      )}
    </>
  );
}

export function GroupPage() {
  const { id } = useParams<{ id: string }>();
  const groupId = Number(id);
  return (
    <Shell back={GROUPS} backLabel="All groups">
      <Gate>{() => <Thread groupId={groupId} />}</Gate>
    </Shell>
  );
}

const KINDS = [
  { kind: "message", label: "Message", icon: MessagesSquare, hint: "Write a message" },
  { kind: "cover", label: "Need cover", icon: HandHelping, hint: "What do you need covered, and when?" },
  { kind: "availability", label: "Availability", icon: CalendarCheck, hint: "Ask who can serve, and when" },
] as const;

function Thread({ groupId }: { groupId: number }) {
  const q = trpc.chat.thread.useQuery({ groupId }, { refetchInterval: 8_000, retry: false });
  const utils = trpc.useUtils();
  const refresh = () => utils.chat.thread.invalidate({ groupId });
  const fail = (e: { message: string }) => toast.error(e.message);
  const [kind, setKind] = useState<(typeof KINDS)[number]["kind"]>("message");
  const [body, setBody] = useState("");
  const [people, setPeople] = useState(false);
  const post = trpc.chat.post.useMutation({
    onSuccess: async () => {
      setBody("");
      setKind("message");
      await refresh();
    },
    onError: fail,
  });
  const answer = trpc.chat.answer.useMutation({ onSuccess: refresh, onError: fail });
  const remove = trpc.chat.remove.useMutation({ onSuccess: refresh, onError: fail });
  const report = trpc.chat.report.useMutation({
    onSuccess: async () => {
      toast.success("Thank you. Your group's leaders will see this.");
      await refresh();
    },
    onError: fail,
  });
  const end = useRef<HTMLDivElement>(null);
  const lastId = q.data?.messages.at(-1)?.id ?? 0;
  useEffect(() => {
    if (!lastId) return;
    markRead(groupId, lastId);
    end.current?.scrollIntoView({ block: "end" });
  }, [groupId, lastId]);
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState message={q.error.message} retry={() => q.refetch()} />;
  const d = q.data!;
  const names = (m: (typeof d.messages)[number], a: string) => m.answers.filter(x => x.answer === a).map(x => x.name);
  return (
    <>
      <div className="chat-head">
        <div>
          <h1 className="chat-title">{d.group.name}</h1>
          <p className="muted">{d.group.description}</p>
        </div>
        <button className="button secondary" aria-expanded={people} onClick={() => setPeople(v => !v)}>
          <Users size={18} /> {d.members.length}
        </button>
      </div>
      {people && (
        <ul className="chat-people">
          {d.members.map(m => (
            <li key={m.name}>
              {m.name} {m.leader && <span className="tag">Leader</span>}
            </li>
          ))}
          {d.members.length === 0 && <li>No one has been added yet.</li>}
        </ul>
      )}
      <p className="chat-rule">For serving, schedules and coverage. Please keep private matters and other people's news out of the chat.</p>
      <div className="chat-messages" aria-live="polite">
        {d.messages.length === 0 && <p className="muted">No messages yet.</p>}
        {d.messages.map(m => (
          <article key={m.id} className={`chat-bubble ${m.mine ? "mine" : ""} ${m.kind !== "message" ? "ask" : ""}`}>
            <header>
              <strong>{m.mine ? "You" : m.author}</strong>
              <time>{when(m.createdAt)}</time>
            </header>
            {m.kind !== "message" && (
              <span className="chat-kind">{m.kind === "cover" ? "Someone needed to cover" : "Who's available?"}</span>
            )}
            <p>{m.body}</p>
            {m.kind === "cover" && (
              <div className="chat-answers">
                {names(m, "yes").length > 0 && (
                  <p className="chat-covered">
                    <Check size={18} /> Covered by {names(m, "yes").join(", ")}
                  </p>
                )}
                {!m.mine && (m.myAnswer === "yes" || names(m, "yes").length === 0) && (
                  <button
                    className={`button ${m.myAnswer === "yes" ? "secondary" : "primary"}`}
                    disabled={answer.isPending}
                    onClick={() => answer.mutate({ id: m.id, answer: m.myAnswer === "yes" ? null : "yes" })}
                  >
                    <HandHelping size={18} /> {m.myAnswer === "yes" ? "I can't after all" : "I can cover"}
                  </button>
                )}
              </div>
            )}
            {m.kind === "availability" && (
              <div className="chat-answers">
                <div className="chat-choices">
                  {(["yes", "no", "maybe"] as const).map(a => (
                    <button
                      key={a}
                      className={`button ${m.myAnswer === a ? "primary" : "secondary"}`}
                      aria-pressed={m.myAnswer === a}
                      disabled={answer.isPending}
                      onClick={() => answer.mutate({ id: m.id, answer: m.myAnswer === a ? null : a })}
                    >
                      {a === "yes" ? "Yes" : a === "no" ? "No" : "Maybe"} {names(m, a).length}
                    </button>
                  ))}
                </div>
                {(["yes", "maybe", "no"] as const).map(
                  a =>
                    names(m, a).length > 0 && (
                      <p key={a} className="chat-names">
                        <b>{a === "yes" ? "Yes" : a === "no" ? "No" : "Maybe"}:</b> {names(m, a).join(", ")}
                      </p>
                    )
                )}
              </div>
            )}
            <footer>
              {m.reported && <span className="tag">Reported</span>}
              {m.canRemove && (
                <button className="text-button" disabled={remove.isPending} onClick={() => window.confirm("Remove this message for everyone?") && remove.mutate({ id: m.id })}>
                  <Trash2 size={15} /> Remove
                </button>
              )}
              {!m.mine && (
                <button className="text-button" disabled={report.isPending} onClick={() => report.mutate({ id: m.id })}>
                  <Flag size={15} /> Report
                </button>
              )}
            </footer>
          </article>
        ))}
        <div ref={end} />
      </div>
      {d.canPost ? (
        <form
          className="chat-compose"
          onSubmit={e => {
            e.preventDefault();
            post.mutate({ groupId, kind, body });
          }}
        >
          <div className="chat-kinds" role="group" aria-label="What are you sending?">
            {KINDS.map(k => (
              <button key={k.kind} type="button" aria-pressed={kind === k.kind} className={kind === k.kind ? "on" : ""} onClick={() => setKind(k.kind)}>
                <k.icon size={17} /> {k.label}
              </button>
            ))}
          </div>
          <div className="chat-send">
            <textarea
              rows={2}
              maxLength={1000}
              required
              value={body}
              onChange={e => setBody(e.target.value)}
              aria-label={KINDS.find(k => k.kind === kind)!.hint}
              placeholder={KINDS.find(k => k.kind === kind)!.hint}
            />
            <button className="button primary" aria-label="Send" disabled={!body.trim() || post.isPending}>
              {post.isPending ? <Loader2 className="spin" size={20} /> : <Send size={20} />}
            </button>
          </div>
        </form>
      ) : (
        <p className="muted">Only leaders post in this group.</p>
      )}
    </>
  );
}

/** Owner's page: who is in each chat, their codes, and the switch that opens the chats to members. */
export function GroupsAdmin() {
  const q = trpc.chat.admin.useQuery(undefined, { retry: false });
  const utils = trpc.useUtils();
  const refresh = () => utils.chat.invalidate();
  const fail = (e: { message: string }) => toast.error(e.message);
  const [text, setText] = useState("");
  const [group, setGroup] = useState("");
  const [made, setMade] = useState<null | { name: string; code: string }>(null);
  const setOpen = trpc.chat.setOpen.useMutation({ onSuccess: refresh, onError: fail });
  const add = trpc.chat.addPeople.useMutation({
    onSuccess: async r => {
      if (r.added) toast.success(`${r.added} ${r.added === 1 ? "name" : "names"} placed in groups`);
      if (r.unknown.length) toast.error(`No group called: ${r.unknown.join(", ")}`, { duration: 9000 });
      else setText("");
      await refresh();
    },
    onError: fail,
  });
  const setMember = trpc.chat.setMember.useMutation({ onSuccess: refresh, onError: fail });
  const removePerson = trpc.chat.removePerson.useMutation({ onSuccess: refresh, onError: fail });
  const makeCode = trpc.chat.makeCode.useMutation({
    onSuccess: async r => {
      setMade(r);
      await refresh();
    },
    onError: fail,
  });
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState message={q.error.message} retry={() => q.refetch()} />;
  const d = q.data!;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">SERVING TOGETHER</span>
          <h1>Group chats</h1>
          <p>People see only the groups they're in. Phone numbers are never shown. Add adults only.</p>
        </div>
        <Link href={GROUPS} className="button primary">
          <MessagesSquare size={17} /> Open the chats
        </Link>
      </div>
      <section className="chat-panel">
        <h2>{d.open ? "Open to members" : "Only you can see the chats"}</h2>
        <p>
          {d.open
            ? "Anyone you gave a code can use their groups."
            : "Look around and test freely. Members see nothing until you open them."}
        </p>
        <button
          className={`button ${d.open ? "secondary" : "primary"}`}
          disabled={setOpen.isPending}
          onClick={() => (d.open || window.confirm("Open the group chats to everyone with a code?")) && setOpen.mutate({ open: !d.open })}
        >
          {d.open ? "Close the chats" : "Open to members"}
        </button>
      </section>
      <section className="chat-panel">
        <h2>Add people</h2>
        <form
          onSubmit={e => {
            e.preventDefault();
            add.mutate({ text, group });
          }}
        >
          <label>
            Group
            <select value={group} onChange={e => setGroup(e.target.value)}>
              <option value="">My list has [group names] in it</option>
              {d.groups.filter(g => !g.everyone).map(g => (
                <option key={g.id}>{g.name}</option>
              ))}
            </select>
          </label>
          <label>
            Names, one on each line. Put * before a leader's name.
            <textarea rows={5} value={text} onChange={e => setText(e.target.value)} maxLength={30000} required />
          </label>
          <button className="button primary" disabled={!text.trim() || add.isPending}>
            {add.isPending ? <Loader2 className="spin" size={17} /> : <Check size={17} />} Add to groups
          </button>
        </form>
      </section>
      {made && (
        <section className="chat-panel chat-code" role="status">
          <p>
            Code for <b>{made.name}</b>
          </p>
          <strong>{made.code}</strong>
          <p>Give it only to {made.name.split(" ")[0]}. It won't be shown again. A new code replaces the old one.</p>
          <button className="button secondary" onClick={() => setMade(null)}>
            Done
          </button>
        </section>
      )}
      {d.groups.map(g => (
        <details key={g.id} className="chat-panel chat-admin-group">
          <summary>
            <strong>{g.name}</strong>
            <span>{g.members.length}</span>
          </summary>
          <p className="muted">{g.everyone ? "Everyone in any group is included here. Only leaders post." : g.description}</p>
          {g.members.map(m => (
            <div key={m.id} className="chat-admin-person">
              <span>
                {m.name} {m.leader && <span className="tag">Leader</span>} {m.hasCode && <span className="tag">Has a code</span>}
              </span>
              <span className="chat-admin-tools">
                <button className="button secondary" disabled={makeCode.isPending} onClick={() => (!m.hasCode || window.confirm(`Give ${m.name} a new code? The old one stops working.`)) && makeCode.mutate({ personId: m.id })}>
                  <KeyRound size={15} /> {m.hasCode ? "New code" : "Make code"}
                </button>
                <button className="button secondary" disabled={setMember.isPending} onClick={() => setMember.mutate({ groupId: g.id, personId: m.id, role: m.leader ? "member" : "leader" })}>
                  {m.leader ? "Not a leader" : "Make leader"}
                </button>
                <button
                  className="icon-button"
                  aria-label={g.everyone ? `Remove ${m.name} from all chats` : `Remove ${m.name} from ${g.name}`}
                  disabled={setMember.isPending || removePerson.isPending}
                  onClick={() =>
                    g.everyone
                      ? window.confirm(`Remove ${m.name} from every group chat?`) && removePerson.mutate({ personId: m.id })
                      : window.confirm(`Remove ${m.name} from ${g.name}?`) && setMember.mutate({ groupId: g.id, personId: m.id, role: "out" })
                  }
                >
                  <UserMinus size={17} />
                </button>
              </span>
            </div>
          ))}
        </details>
      ))}
    </>
  );
}
