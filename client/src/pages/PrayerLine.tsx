import { HandHeart, MessageSquareText, Voicemail, Check, RotateCcw, LogIn } from "lucide-react";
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

/** Prayer Line: texts and voicemails sent to (866) 655-PRAY. Leaders only. */
export default function PrayerLine() {
  const list = trpc.prayer.list.useQuery(undefined, { retry: false, refetchInterval: 60_000 });
  const utils = trpc.useUtils();
  const setStatus = trpc.prayer.setStatus.useMutation({
    onSuccess: () => utils.prayer.list.invalidate(),
  });
  if (list.isLoading) return <LoadingState />;
  if (list.error) return <ErrorState message={list.error.message} retry={() => list.refetch()} />;
  const items = list.data ?? [];
  const open = items.filter((i: any) => i.status === "new");
  const done = items.filter((i: any) => i.status === "prayed");

  const card = (i: any) => (
    <article key={i.id} className={`inbox-card prayer-card ${i.status === "prayed" ? "is-done" : ""}`}>
      <div className="inbox-detail">
        <p className="inbox-tags">
          <span className="tag">
            {i.kind === "text" ? <MessageSquareText size={12} /> : <Voicemail size={12} />}{" "}
            {i.kind === "text" ? "Text" : `Voicemail · ${i.seconds ?? 0} sec`}
          </span>
          <span className="inbox-when">{when(i.createdAt)}</span>
        </p>
        <h3>
          <a href={`tel:${i.fromRaw}`}>{i.from}</a>
        </h3>
        {i.kind === "text" ? (
          <p className="prayer-body">{i.body}</p>
        ) : (
          <>
          {i.body && <p className="fine-print">{i.body}</p>}
          <audio controls preload="none" src={`/api/prayer/recording/${i.id}`} className="prayer-audio" />
          </>
        )}
        <div className="ad-report-actions">
          {i.status === "new" ? (
            <button
              className="button primary"
              disabled={setStatus.isPending}
              onClick={() => setStatus.mutate({ id: i.id, status: "prayed" })}
            >
              <Check size={16} /> {i.desk === "office" ? "Done" : "Prayed for"}
            </button>
          ) : (
            <button
              className="button secondary"
              disabled={setStatus.isPending}
              onClick={() => setStatus.mutate({ id: i.id, status: "new" })}
            >
              <RotateCcw size={16} /> Move back to new
            </button>
          )}
          <a className="button secondary" href={`sms:${i.fromRaw}`}>
            Text back from my phone
          </a>
        </div>
      </div>
    </article>
  );

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">PRAYER LINE AND CHURCH NUMBER</span>
          <h1>Phone messages</h1>
          <p>
            Texts and voicemails from callers. The label shows what each one is about. Mark each
            one once someone has prayed or called back.
          </p>
        </div>
      </div>
      <h2 className="ad-admin-heading">
        <HandHeart size={18} /> New ({open.length})
      </h2>
      {open.length === 0 ? <p className="muted">No new messages.</p> : <div className="card-inbox">{open.map(card)}</div>}
      {done.length > 0 && (
        <>
          <h2 className="ad-admin-heading">Finished ({done.length})</h2>
          <div className="card-inbox">{done.map(card)}</div>
        </>
      )}
    </>
  );
}

/** Standalone /prayer page for approved leaders who aren't the owner (e.g. the church administrator). */
export function PrayerLinePage() {
  const pilot = trpc.pilot.status.useQuery();
  if (pilot.isLoading) return <LoadingState />;
  return (
    <div className="member-page">
      <header className="member-header no-print">
        <Brand />
      </header>
      <main className="member-main alerts-standalone">
        {pilot.data?.authenticated ? (
          <PrayerLine />
        ) : (
          <section className="empty-state">
            <h1>Prayer Line</h1>
            <p>Sign in with your church Google account to see prayer requests.</p>
            <button className="button primary" onClick={() => startLogin()}>
              <LogIn size={17} /> Sign in with Google
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
