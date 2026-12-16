import { toast } from "sonner";
import { formatDate } from "@shared/bulletin";
import { trpc } from "@/lib/trpc";
import { LoadingState, ErrorState } from "./Access";
import { pretty, when } from "./ChurchTexts";

/** Leaders: what goes out Monday, and who still needs to sign up. */
export function ServingAdmin() {
  const q = trpc.serving.overview.useQuery(undefined, { retry: false, refetchInterval: 60_000 });
  const utils = trpc.useUtils();
  const refresh = () => utils.serving.overview.invalidate();
  const fail = (e: { message: string }) => toast.error(e.message.startsWith("[") ? "Check the name and the 10-digit cell number." : e.message);
  const setOn = trpc.serving.setOn.useMutation({ onSuccess: refresh, onError: fail });
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState message={q.error.message} retry={() => q.refetch()} />;
  const d = q.data!;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">SERVING TOGETHER</span>
          <h1>Serving reminders</h1>
          <p>
            Texts go out Mondays at 9 AM{d.number ? ` from ${pretty(d.number)}` : ""} to people on the serving schedule who agreed to
            get them ({d.signedUp} so far). Add people and read replies on the Church texts page.
          </p>
        </div>
      </div>
      <section className="chat-panel">
        <h2>{d.on ? "Reminders are on" : "Reminders are off"}</h2>
        <p>{d.on ? "LifeLine sends them by itself every Monday." : "Nothing is texted until the church owner turns them on."}</p>
        {!d.number && <p className="connection-error">These wait until the church number is approved for texting. They never go out from the prayer line.</p>}
        {d.isOwner && (
          <button
            className={`button ${d.on ? "secondary" : "primary"}`}
            disabled={setOn.isPending || (!d.on && !d.number)}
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
      {d.log.length > 0 && (
        <section className="chat-panel">
          <h2>Recent texts</h2>
          {d.log.map(s => (
            <div key={s.id} className="serving-item">
              <strong>{s.name}</strong> <small>{s.sent ? `sent ${when(s.at)}` : s.error?.includes("21610") ? "not sent: they replied STOP" : s.error ? `not sent yet: ${s.error}` : "waiting to send"}</small>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
