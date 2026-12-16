import { useMemo, useState } from "react";
import {
  BadgeCheck,
  Download,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  MapPinOff,
  RotateCcw,
  UserPlus,
  Users,
  Clock3,
} from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { startLogin } from "@/const";
import Brand from "@/components/Brand";
import { LoadingState, ErrorState } from "./Access";

const TZ = "America/New_York";
const fmtTime = (d: Date | string) =>
  new Date(d).toLocaleString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const fmtDay = (d: Date | string) =>
  new Date(d).toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
const fmtWhen = (d: Date | string) => `${fmtDay(d)} · ${fmtTime(d)}`;
const dayKey = (d: Date | string) => new Date(d).toLocaleDateString("en-CA", { timeZone: TZ });

/** Distance in feet up to a quarter mile, then miles. */
export function distanceLabel(meters: number | null | undefined) {
  if (meters === null || meters === undefined) return "";
  const feet = meters * 3.28084;
  return feet < 1320 ? `${Math.round(feet / 10) * 10} ft` : `${(meters / 1609.34).toFixed(1)} mi`;
}
const mapLink = (lat: string | number, lng: string | number) =>
  `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

type Position = { latitude: number; longitude: number; accuracy: number };

/** The phone's current location. Rejects with a plain-language message. */
function currentPosition(): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator))
      return reject(new Error("This phone or browser can't share its location."));
    navigator.geolocation.getCurrentPosition(
      p => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
      err =>
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? "Location is turned off for this app. Turn on Location in your phone's Settings for WholeLife Church (or your browser), then try again."
              : err.code === err.TIMEOUT
                ? "Your phone took too long to find its location. Step near a window or outside and try again."
                : "Your phone couldn't find its location. Try again in a moment."
          )
        ),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  });
}

// ─────────────────────────── Leaders & paid volunteers ───────────────────────────

/** /checkin — leaders and paid volunteers check in and out. Records time and location. */
export function StaffCheckinPage() {
  const me = trpc.checkin.me.useQuery(undefined, { retry: false });
  const utils = trpc.useUtils();
  const [pin, setPin] = useState("");
  const [locating, setLocating] = useState<null | "in" | "out">(null);
  const [done, setDone] = useState<null | { kind: "in" | "out"; createdAt: Date; onSite: boolean | null; distanceMeters: number | null }>(null);

  const identify = trpc.checkin.identify.useMutation({
    onSuccess: async () => {
      setPin("");
      await utils.checkin.me.invalidate();
    },
    onError: e => toast.error(e.message),
  });
  const forget = trpc.checkin.forget.useMutation({
    onSuccess: async () => {
      setDone(null);
      await utils.checkin.me.invalidate();
    },
  });
  const punch = trpc.checkin.punch.useMutation({
    onSuccess: async r => {
      setDone({ kind: r.kind, createdAt: new Date(r.createdAt), onSite: r.onSite, distanceMeters: r.distanceMeters });
      await utils.checkin.me.invalidate();
    },
    onError: async e => {
      toast.error(e.message);
      if (e.data?.code === "UNAUTHORIZED") await utils.checkin.me.invalidate();
    },
  });

  const go = async (kind: "in" | "out") => {
    setLocating(kind);
    try {
      const pos = await currentPosition();
      punch.mutate({ kind, ...pos });
    } catch (e) {
      toast.error((e as Error).message, { duration: 9000 });
    } finally {
      setLocating(null);
    }
  };

  if (me.isLoading) return <LoadingState />;
  const person = me.data;
  const busy = Boolean(locating) || punch.isPending;
  const spinning = (kind: "in" | "out") => locating === kind || (punch.isPending && punch.variables?.kind === kind);
  const checkedIn = person?.last?.kind === "in" && dayKey(person.last.createdAt) === dayKey(new Date());

  return (
    <div className="member-page">
      <header className="member-header no-print">
        <Brand />
      </header>
      <main className="member-main checkin-page">
        <span className="eyebrow">LEADERS &amp; PAID VOLUNTEERS</span>
        <h1>Staff check-in</h1>

        {!person ? (
          <form
            className="checkin-card"
            onSubmit={e => {
              e.preventDefault();
              identify.mutate({ pin });
            }}
          >
            <KeyRound size={28} />
            <p>
              Staff check-in is only for leaders and paid volunteers chosen by the church office. If you were given a
              PIN, enter it below. This phone will remember you after that.
            </p>
            <input
              className="checkin-pin"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{4}"
              maxLength={4}
              value={pin}
              onChange={e => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              aria-label="4-digit PIN"
              placeholder="••••"
              autoFocus
            />
            <button className="button primary checkin-big" disabled={pin.length !== 4 || identify.isPending}>
              {identify.isPending ? <Loader2 className="spin" size={20} /> : <LogIn size={20} />} Continue
            </button>
            <p className="fine-print">Should you be checking in? Ask Deacon Shelley Silverman in the church office.</p>
          </form>
        ) : (
          <section className="checkin-card">
            <p className="checkin-hello">
              Hello, <strong>{person.name}</strong>
              <span className="tag">{person.role}</span>
            </p>

            {done ? (
              <div className="checkin-done" role="status">
                <BadgeCheck size={40} />
                <h2>{done.kind === "in" ? "You're checked in" : "You're checked out"}</h2>
                <p className="checkin-time">{fmtWhen(done.createdAt)}</p>
                <p>
                  {done.onSite === true
                    ? "Location: at the church"
                    : done.onSite === false
                      ? `Location: ${distanceLabel(done.distanceMeters)} from the church`
                      : "Location recorded"}
                </p>
                <button className="button secondary" onClick={() => setDone(null)}>
                  Done
                </button>
              </div>
            ) : (
              <>
                {person.last && (
                  <p className="muted">
                    Last {person.last.kind === "in" ? "checked in" : "checked out"}: {fmtWhen(person.last.createdAt)}
                  </p>
                )}
                <div className="checkin-actions">
                  <button
                    className={`button checkin-big ${checkedIn ? "secondary" : "primary"}`}
                    disabled={busy}
                    onClick={() => go("in")}
                  >
                    {spinning("in") ? <Loader2 className="spin" size={22} /> : <LogIn size={22} />} Check in
                  </button>
                  <button
                    className={`button checkin-big ${checkedIn ? "primary" : "secondary"}`}
                    disabled={busy}
                    onClick={() => go("out")}
                  >
                    {spinning("out") ? <Loader2 className="spin" size={22} /> : <LogOut size={22} />} Check out
                  </button>
                </div>
                {locating && <p className="muted">Finding your location…</p>}
                <p className="fine-print">
                  <MapPin size={13} /> Your location is saved only when you tap Check in or Check out, and only
                  church leaders can see it.
                </p>
              </>
            )}
            <button className="text-button checkin-switch" onClick={() => forget.mutate()} disabled={forget.isPending}>
              Not {person.name.split(" ")[0]}? Use a different PIN
            </button>
          </section>
        )}
      </main>
    </div>
  );
}

// ─────────────────────────── Leaders' view ───────────────────────────

type Row = {
  id: number;
  staffId: number;
  kind: "in" | "out";
  latitude: string;
  longitude: string;
  accuracyMeters: number | null;
  distanceMeters: number | null;
  onSite: boolean | null;
  createdAt: Date | string;
  name: string;
  role: "leader" | "paid_volunteer";
};
const roleLabel = (r: string) => (r === "leader" ? "Leader" : "Paid volunteer");

/** Hours per person: each check-in paired with the next check-out the same day. */
function hoursByPerson(rows: Row[]) {
  const sorted = [...rows].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
  const open = new Map<number, Row>();
  const totals = new Map<number, { name: string; role: string; minutes: number; shifts: number; unclosed: number }>();
  const entry = (r: Row) => {
    if (!totals.has(r.staffId)) totals.set(r.staffId, { name: r.name, role: r.role, minutes: 0, shifts: 0, unclosed: 0 });
    return totals.get(r.staffId)!;
  };
  for (const r of sorted) {
    const t = entry(r);
    const start = open.get(r.staffId);
    if (r.kind === "in") {
      if (start) t.unclosed += 1;
      open.set(r.staffId, r);
    } else if (start && dayKey(start.createdAt) === dayKey(r.createdAt)) {
      t.minutes += (+new Date(r.createdAt) - +new Date(start.createdAt)) / 60000;
      t.shifts += 1;
      open.delete(r.staffId);
    }
  }
  for (const id of Array.from(open.keys())) totals.get(id)!.unclosed += 1;
  return Array.from(totals.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function downloadCsv(rows: Row[]) {
  const header = ["Date", "Time", "Name", "Role", "In/Out", "At church", "Distance", "GPS accuracy (ft)", "Latitude", "Longitude", "Map"];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = rows.map(r =>
    [
      dayKey(r.createdAt),
      fmtTime(r.createdAt),
      r.name,
      roleLabel(r.role),
      r.kind === "in" ? "Check in" : "Check out",
      r.onSite === null ? "" : r.onSite ? "Yes" : "No",
      distanceLabel(r.distanceMeters),
      r.accuracyMeters === null ? "" : Math.round(r.accuracyMeters * 3.28084),
      r.latitude,
      r.longitude,
      mapLink(r.latitude, r.longitude),
    ]
      .map(esc)
      .join(",")
  );
  const blob = new Blob([[header.map(esc).join(","), ...lines].join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `WholeLife staff check-ins ${dayKey(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Staff check-in log, roster and church location. Owner and approved leaders. */
export default function StaffLog() {
  const [days, setDays] = useState(31);
  const q = trpc.checkin.overview.useQuery({ days }, { retry: false, refetchInterval: 60_000 });
  const utils = trpc.useUtils();
  const refresh = () => utils.checkin.overview.invalidate();
  const [name, setName] = useState("");
  const [role, setRole] = useState<"leader" | "paid_volunteer">("leader");
  const [newPin, setNewPin] = useState<null | { name: string; pin: string }>(null);
  const [locating, setLocating] = useState(false);

  const add = trpc.checkin.addStaff.useMutation({
    onSuccess: r => {
      setNewPin(r);
      setName("");
      refresh();
    },
    onError: e => toast.error(e.message),
  });
  const reset = trpc.checkin.resetPin.useMutation({ onError: e => toast.error(e.message) });
  const setActive = trpc.checkin.setActive.useMutation({ onSuccess: refresh, onError: e => toast.error(e.message) });
  const setSite = trpc.checkin.setSite.useMutation({
    onSuccess: () => {
      toast.success("Church location saved.");
      refresh();
    },
    onError: e => toast.error(e.message),
  });

  const rows = (q.data?.checkins ?? []) as Row[];
  const hours = useMemo(() => hoursByPerson(rows), [rows]);
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState message={q.error.message} retry={() => q.refetch()} />;
  const d = q.data!;
  const today = dayKey(new Date());
  const here = d.staff.filter((s: any) => s.active && s.last?.kind === "in" && dayKey(s.last.createdAt) === today);
  const checkinUrl = `${window.location.origin}/checkin`;

  const saveSiteHere = async () => {
    setLocating(true);
    try {
      const pos = await currentPosition();
      setSite.mutate({ latitude: pos.latitude, longitude: pos.longitude, radius: d.site?.radius ?? d.defaultRadius });
    } catch (e) {
      toast.error((e as Error).message, { duration: 9000 });
    } finally {
      setLocating(false);
    }
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">LEADERS &amp; PAID VOLUNTEERS</span>
          <h1>Staff check-in</h1>
          <p>
            Only the leaders and paid volunteers you add here can check in. They enter their PIN once at{" "}
            <a href={checkinUrl}>{checkinUrl.replace(/^https?:\/\//, "")}</a>; their phone remembers them after that, and a <b>Staff check-in</b>{" "}
            button shows on LifeLine for them only. Members never see it. Every check-in saves the time and the phone's location.
          </p>
        </div>
      </div>

      <h2 className="ad-admin-heading">
        <Clock3 size={18} /> Checked in now ({here.length})
      </h2>
      {here.length === 0 ? (
        <p className="muted">No one is checked in right now.</p>
      ) : (
        <p>
          {here.map((s: any) => `${s.name} (since ${fmtTime(s.last.createdAt)})`).join(" · ")}
        </p>
      )}

      <div className="checkin-log-head">
        <h2 className="ad-admin-heading">Check-ins</h2>
        <div className="button-row">
          <select value={days} onChange={e => setDays(Number(e.target.value))} aria-label="Time period">
            <option value={7}>Last 7 days</option>
            <option value={31}>Last 31 days</option>
            <option value={92}>Last 3 months</option>
            <option value={366}>Last 12 months</option>
          </select>
          <button className="button secondary" disabled={!rows.length} onClick={() => downloadCsv(rows)}>
            <Download size={16} /> Download spreadsheet
          </button>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="muted">No check-ins in this period yet.</p>
      ) : (
        <div className="checkin-table-wrap">
          <table className="checkin-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Name</th>
                <th></th>
                <th>Location</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td>{fmtWhen(r.createdAt)}</td>
                  <td>
                    {r.name}
                    <small>{roleLabel(r.role)}</small>
                  </td>
                  <td>
                    <span className={`tag ${r.kind === "in" ? "tag-in" : ""}`}>{r.kind === "in" ? "In" : "Out"}</span>
                  </td>
                  <td>
                    <a href={mapLink(r.latitude, r.longitude)} target="_blank" rel="noopener noreferrer">
                      {r.onSite === true ? (
                        <>
                          <MapPin size={14} /> At church
                        </>
                      ) : r.onSite === false ? (
                        <span className="checkin-away">
                          <MapPinOff size={14} /> {distanceLabel(r.distanceMeters)} away
                        </span>
                      ) : (
                        <>
                          <MapPin size={14} /> View map
                        </>
                      )}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hours.length > 0 && (
        <>
          <h2 className="ad-admin-heading">Hours in this period</h2>
          <div className="checkin-table-wrap">
            <table className="checkin-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Hours</th>
                  <th>Times served</th>
                </tr>
              </thead>
              <tbody>
                {hours.map(h => (
                  <tr key={h.name}>
                    <td>
                      {h.name}
                      <small>{roleLabel(h.role)}</small>
                    </td>
                    <td>{(h.minutes / 60).toFixed(1)}</td>
                    <td>
                      {h.shifts}
                      {h.unclosed ? <small>{h.unclosed} without a check-out</small> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2 className="ad-admin-heading">
        <Users size={18} /> People who check in
      </h2>
      {newPin && (
        <div className="alert-confirm checkin-pin-note" role="status">
          <p>
            <strong>{newPin.name}</strong>'s PIN is <strong className="checkin-pin-show">{newPin.pin}</strong>. Give it to
            them now; it won't be shown again. (You can always make a new one.) No one else sees the check-in option.
          </p>
          <div className="ad-report-actions">
            <a
              className="button primary"
              href={`sms:?&body=${encodeURIComponent(
                `WholeLife staff check-in: open ${checkinUrl} on your phone and enter your PIN ${newPin.pin}. Your phone will remember you, so after that just open the same link (save it to your Home Screen) and tap Check in when you arrive and Check out when you leave.`
              )}`}
            >
              Text it to them
            </a>
            <button className="button secondary" onClick={() => setNewPin(null)}>
              Got it
            </button>
          </div>
        </div>
      )}
      <form
        className="alert-form checkin-add"
        onSubmit={e => {
          e.preventDefault();
          add.mutate({ name, role });
        }}
      >
        <label>
          Name
          <input value={name} maxLength={120} onChange={e => setName(e.target.value)} placeholder="Full name" required />
        </label>
        <label>
          Role
          <select value={role} onChange={e => setRole(e.target.value as typeof role)}>
            <option value="leader">Leader</option>
            <option value="paid_volunteer">Paid volunteer</option>
          </select>
        </label>
        <button className="button primary" disabled={!name.trim() || add.isPending}>
          <UserPlus size={16} /> Add and make a PIN
        </button>
      </form>
      {d.staff.length === 0 ? (
        <p className="muted">No one added yet.</p>
      ) : (
        <div className="card-inbox">
          {d.staff.map((s: any) => (
            <article key={s.id} className={`inbox-card ${s.active ? "" : "is-done"}`}>
              <div className="inbox-detail">
                <p className="inbox-tags">
                  <span className="tag">{roleLabel(s.role)}</span>
                  {!s.active && <span className="tag">Turned off</span>}
                  {s.last && (
                    <span className="inbox-when">
                      Last {s.last.kind === "in" ? "in" : "out"} {fmtWhen(s.last.createdAt)}
                    </span>
                  )}
                </p>
                <h3>{s.name}</h3>
                <div className="ad-report-actions">
                  <button
                    className="button secondary"
                    disabled={reset.isPending}
                    onClick={() =>
                      reset.mutate({ id: s.id }, { onSuccess: r => setNewPin({ name: s.name, pin: r.pin }) })
                    }
                  >
                    <RotateCcw size={16} /> New PIN
                  </button>
                  <button
                    className="button secondary"
                    disabled={setActive.isPending}
                    onClick={() => setActive.mutate({ id: s.id, active: !s.active })}
                  >
                    {s.active ? "Turn off check-in" : "Turn back on"}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <h2 className="ad-admin-heading">
        <MapPin size={18} /> Church location
      </h2>
      <p>
        {d.site ? (
          <>
            Saved. Check-ins within about {distanceLabel(d.site.radius)} count as "at church."{" "}
            <a href={mapLink(d.site.latitude, d.site.longitude)} target="_blank" rel="noopener noreferrer">
              See it on a map
            </a>
            .
          </>
        ) : (
          <>Not set yet. Until it is, check-ins still save the location, but can't say whether the person was at church.</>
        )}
      </p>
      <p className="fine-print">Stand inside the church building, then tap the button. Do this again if the church moves.</p>
      <button className="button secondary" disabled={locating || setSite.isPending} onClick={saveSiteHere}>
        {locating ? <Loader2 size={16} className="spin" /> : <MapPin size={16} />}{" "}
        {d.site ? "Update to where I'm standing" : "Use where I'm standing as the church"}
      </button>
    </>
  );
}

/** Standalone /staff page for approved leaders who aren't the owner (e.g. the church administrator). */
export function StaffLogPage() {
  const pilot = trpc.pilot.status.useQuery();
  if (pilot.isLoading) return <LoadingState />;
  return (
    <div className="member-page">
      <header className="member-header no-print">
        <Brand />
      </header>
      <main className="member-main alerts-standalone">
        {pilot.data?.authenticated ? (
          <StaffLog />
        ) : (
          <section className="empty-state">
            <h1>Staff check-in log</h1>
            <p>Sign in with your church Google account to see check-ins.</p>
            <button className="button primary" onClick={() => startLogin()}>
              <LogIn size={17} /> Sign in with Google
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
