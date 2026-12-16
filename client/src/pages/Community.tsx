import type { ReactNode } from "react";
import { BellRing, MessageSquareText, UserCheck, CalendarCheck, Check, HandHeart, House, LockKeyhole, LogIn, Mic, Phone, Send, Trash2 } from "lucide-react";
import { formatDate } from "@shared/bulletin";
import { trpc } from "@/lib/trpc";
import { startLogin } from "@/const";
import Brand from "@/components/Brand";
import { ServingAdmin } from "./Serving";
import { TextsAdmin } from "./ChurchTexts";
import { VoicePrayerAdmin } from "./VoicePrayer";
import { FrontPageAdmin } from "./FrontPageAdmin";
import { LoadingState, ErrorState } from "./Access";

const when = (d: Date | string) =>
  new Date(d).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Leaders approve requests for the Prayer Wall and see the leaders-only ones. */
export function PrayerWallAdmin() {
  const query = trpc.wall.queue.useQuery(undefined, { retry: false, refetchInterval: 60_000 });
  const utils = trpc.useUtils();
  const refresh = () => utils.wall.invalidate();
  const approve = trpc.wall.approve.useMutation({ onSuccess: refresh });
  const remove = trpc.wall.remove.useMutation({ onSuccess: refresh });
  if (query.isLoading) return <LoadingState />;
  if (query.error) return <ErrorState message={query.error.message} retry={() => query.refetch()} />;
  const items = query.data ?? [];
  const busy = approve.isPending || remove.isPending;
  const wall = items.filter((i: any) => i.audience === "wall");
  const pending = wall.filter((i: any) => i.status === "pending");
  const live = wall.filter((i: any) => i.status === "approved" && i.expiresAt && new Date(i.expiresAt).getTime() > Date.now());
  const priv = items.filter((i: any) => i.audience === "leaders");
  const row = (i: (typeof items)[number]) => {
    const isPrivate = i.audience === "leaders";
    const isNew = i.status === "pending";
    return (
      <article key={i.id} className={`inbox-card ${isNew ? "unread" : ""}`}>
        <div className="inbox-detail">
          <p className="inbox-tags">
            {isPrivate && (
              <span className="tag">
                <LockKeyhole size={12} /> Leaders only
              </span>
            )}
            <span className="inbox-when">{when(i.createdAt)}</span>
          </p>
          <p className="prayer-body">{i.body}</p>
          <div className="inbox-contact">
            <strong>{i.displayName || "No name given"}</strong>
            {i.phone && (
              <a href={`tel:${i.phone.replace(/[^+\d]/g, "")}`}>
                <Phone size={15} /> {i.phone}
              </a>
            )}
            {!isPrivate && !isNew && <span>{i.prayCount} praying</span>}
          </div>
          <div className="ad-actions">
            {isNew && (
              <button className="button primary" disabled={busy} onClick={() => approve.mutate({ id: i.id })}>
                <Check size={16} /> {isPrivate ? "Prayed for" : "Approve and show"}
              </button>
            )}
            <button className="button secondary" disabled={busy} onClick={() => remove.mutate({ id: i.id })}>
              <Trash2 size={16} /> {isPrivate ? "Remove" : isNew ? "Don't show" : "Take down"}
            </button>
          </div>
        </div>
      </article>
    );
  };
  const group = (title: string, rows: typeof items, none: string) => (
    <>
      <h2 className="ad-admin-heading">
        {title} ({rows.length})
      </h2>
      {rows.length ? <div className="card-inbox">{rows.map(row)}</div> : <p className="muted">{none}</p>}
    </>
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">PRAYING TOGETHER</span>
          <h1>Prayer Wall</h1>
          <p>
            Requests show on the wall only after a leader approves them, and stay up for 30 days. Before approving,
            check for another person's full name or private details.
          </p>
        </div>
      </div>
      {group("Waiting for approval", pending, "Nothing is waiting.")}
      {group("Leaders only", priv, "No private requests.")}
      {group("On the wall now", live, "Nothing is on the wall yet.")}
    </>
  );
}

/** Head counts and names for each event. */
export function EventSignupsAdmin() {
  const query = trpc.events.signups.useQuery(undefined, { retry: false, refetchInterval: 60_000 });
  const utils = trpc.useUtils();
  const remove = trpc.events.remove.useMutation({ onSuccess: () => utils.events.signups.invalidate() });
  if (query.isLoading) return <LoadingState />;
  if (query.error) return <ErrorState message={query.error.message} retry={() => query.refetch()} />;
  const events = query.data ?? [];
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">COMING TOGETHER</span>
          <h1>Event sign-ups</h1>
          <p>
            Special events in the weekly bulletin get an "I'm coming" button automatically. Weekly gatherings and
            online events don't.
          </p>
        </div>
      </div>
      {events.length === 0 ? (
        <section className="empty-state">
          <CalendarCheck size={30} />
          <p>No sign-ups yet. They appear here as members tap "I'm coming."</p>
        </section>
      ) : (
        events.map(e => (
          <section key={e.key} className="signup-group">
            <div className="signup-head">
              <div>
                <h2>{e.title}</h2>
                <p className="muted">{formatDate(e.date)}</p>
              </div>
              <div className="signup-total">
                <strong>{e.people}</strong>
                <span>coming</span>
              </div>
            </div>
            <div className="checkin-table-wrap">
              <table className="checkin-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Party</th>
                    <th>Phone</th>
                    <th>Note</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {e.signups.map((s: any) => (
                    <tr key={s.id}>
                      <td>{s.name}</td>
                      <td>{s.partySize}</td>
                      <td>{s.phone ? <a href={`tel:${s.phone.replace(/[^+\d]/g, "")}`}>{s.phone}</a> : ""}</td>
                      <td>{s.note}</td>
                      <td>
                        <button
                          className="icon-button"
                          aria-label={`Remove ${s.name}`}
                          disabled={remove.isPending}
                          onClick={() => window.confirm(`Remove ${s.name} from this event?`) && remove.mutate({ id: s.id })}
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}
    </>
  );
}

/** Pages for approved leaders who aren't the owner (e.g. the church administrator). */
function Standalone({ title, children }: { title: string; children: ReactNode }) {
  const pilot = trpc.pilot.status.useQuery();
  if (pilot.isLoading) return <LoadingState />;
  return (
    <div className="member-page">
      <header className="member-header no-print">
        <Brand />
      </header>
      <main className="member-main alerts-standalone">
        {pilot.data?.authenticated ? (
          <>
            {window.location.pathname !== "/leaders" && (
              <nav className="leader-tabs no-print" aria-label="Leader pages">
                <a href="/leaders">All leader pages</a>
              </nav>
            )}
            {children}
          </>
        ) : (
          <section className="empty-state">
            <h1>{title}</h1>
            <p>Sign in with your church Google account to continue.</p>
            <button className="button primary" onClick={() => startLogin()}>
              <LogIn size={17} /> Sign in with Google
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
/** Where approved leaders land after signing in. */
export function LeadersPage() {
  const pilot = trpc.pilot.status.useQuery();
  const pages = [
    { href: "/wall", icon: HandHeart, name: "Prayer Wall", text: "Approve prayer requests" },
    { href: "/prayer", icon: Phone, name: "Phone messages", text: "Prayer line and church number" },
    { href: "/signups", icon: CalendarCheck, name: "Event sign-ups", text: "Who is coming" },
    { href: "/voice", icon: Mic, name: "Record a prayer", text: "Monday and Friday prayers" },
    { href: "/front", icon: House, name: "Front page", text: "Short videos that change each week" },
    { href: "/texts", icon: Send, name: "Church texts", text: "Text everyone or one group" },
    { href: "/serving", icon: MessageSquareText, name: "Serving reminders", text: "Monday texts" },
    { href: "/alerts", icon: BellRing, name: "Send an alert", text: "Message everyone with the phone app" },
    { href: "/staff", icon: UserCheck, name: "Staff check-in", text: "Staff list, PINs and hours" },
  ];
  return (
    <Standalone title="Leader pages">
      {pilot.data?.isLeader ? (
        <>
          <h1 className="chat-title">Leader pages</h1>
          <div className="chat-list">
            {pages.map(p => (
              <a key={p.href} href={p.href} className="chat-row">
                <span className="chat-avatar" aria-hidden>
                  <p.icon size={22} />
                </span>
                <span className="chat-row-text">
                  <strong>{p.name}</strong>
                  <small>{p.text}</small>
                </span>
              </a>
            ))}
          </div>
        </>
      ) : (
        <section className="empty-state">
          <h1>This account isn’t approved yet</h1>
          <p>You’re signed in as {pilot.data?.userEmail}. Ask Bishop Odom to approve this email.</p>
          <button className="button primary" onClick={() => startLogin()}>
            <LogIn size={17} /> Use a different account
          </button>
        </section>
      )}
    </Standalone>
  );
}

export const WallPage = () => (
  <Standalone title="Prayer Wall">
    <PrayerWallAdmin />
  </Standalone>
);
export const ServingPage = () => (
  <Standalone title="Serving reminders">
    <ServingAdmin />
  </Standalone>
);
export const TextsPage = () => (
  <Standalone title="Church texts">
    <TextsAdmin />
  </Standalone>
);
export const VoicePage = () => (
  <Standalone title="Record a prayer">
    <VoicePrayerAdmin />
  </Standalone>
);
export const FrontAdminPage = () => (
  <Standalone title="Front page">
    <FrontPageAdmin />
  </Standalone>
);
export const SignupsPage = () => (
  <Standalone title="Event sign-ups">
    <EventSignupsAdmin />
  </Standalone>
);
