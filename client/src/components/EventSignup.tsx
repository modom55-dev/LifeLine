import { useState } from "react";
import { CalendarCheck, Check, Loader2, Minus, Plus } from "lucide-react";
import type { Bulletin } from "@shared/bulletin";
import { churchToday, eventKey, takesSignups } from "@shared/events";
import { trpc } from "@/lib/trpc";

type Saved = { token: string; name: string; phone: string; partySize: number; note: string };
const keyFor = (k: string) => `lifeline:event:${k}`;
function readSaved(k: string): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(keyFor(k)) || "null");
  } catch {
    return null;
  }
}
function writeSaved(k: string, v: Saved | null) {
  try {
    v ? localStorage.setItem(keyFor(k), JSON.stringify(v)) : localStorage.removeItem(keyFor(k));
  } catch {
    /* the sign-up is saved at the church either way */
  }
}

export default function EventSignup({ event }: { event: Bulletin["events"][number] }) {
  const key = eventKey(event);
  const [saved, setSaved] = useState<Saved | null>(() => readSaved(key));
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", partySize: 1, note: "", website: "" });
  const signup = trpc.events.signup.useMutation({
    onSuccess: r => {
      const { website: _unused, ...rest } = form;
      const next = { ...rest, token: r.token };
      writeSaved(key, next);
      setSaved(next);
      setOpen(false);
    },
  });
  const cancel = trpc.events.cancel.useMutation({
    onSuccess: () => {
      writeSaved(key, null);
      setSaved(null);
      setOpen(false);
    },
  });
  if (!takesSignups(event, churchToday())) return null;
  const start = () => {
    if (saved) setForm({ name: saved.name, phone: saved.phone, partySize: saved.partySize, note: saved.note, website: "" });
    signup.reset();
    setOpen(true);
  };
  if (!open)
    return saved ? (
      <div className="rsvp-saved no-print" role="status">
        <span>
          <Check size={18} /> You're signed up · {saved.partySize} {saved.partySize === 1 ? "person" : "people"}
        </span>
        <button type="button" className="text-button" onClick={start}>
          Change or cancel
        </button>
      </div>
    ) : (
      <button type="button" className="button primary rsvp-open no-print" onClick={start}>
        <CalendarCheck size={18} /> I'm coming
      </button>
    );
  const error = signup.error || cancel.error;
  const busy = signup.isPending || cancel.isPending;
  return (
    <form
      className="rsvp-form no-print"
      onSubmit={e => {
        e.preventDefault();
        signup.mutate({ ...form, eventKey: key, token: saved?.token });
      }}
    >
      <label>
        Your name
        <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} minLength={2} maxLength={120} autoComplete="name" required />
      </label>
      <div className="rsvp-count" role="group" aria-label="How many are coming?">
        <span>How many are coming, with you?</span>
        <div>
          <button type="button" aria-label="One fewer" disabled={form.partySize <= 1} onClick={() => setForm(f => ({ ...f, partySize: f.partySize - 1 }))}>
            <Minus size={22} />
          </button>
          <output aria-live="polite">{form.partySize}</output>
          <button type="button" aria-label="One more" disabled={form.partySize >= 20} onClick={() => setForm(f => ({ ...f, partySize: f.partySize + 1 }))}>
            <Plus size={22} />
          </button>
        </div>
      </div>
      <label>
        <span>
          Phone <span className="optional">Optional</span>
        </span>
        <input type="tel" inputMode="tel" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} maxLength={40} autoComplete="tel" />
      </label>
      <label>
        <span>
          Anything we should know? <span className="optional">Optional</span>
        </span>
        <input value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} maxLength={300} />
      </label>
      <input className="hp-field" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={form.website} onChange={e => setForm(f => ({ ...f, website: e.target.value }))} />
      {error && (
        <p className="connection-error" role="alert">
          {error.message}
        </p>
      )}
      <button className="button primary wide" disabled={busy}>
        {signup.isPending ? <Loader2 className="spin" size={17} /> : <Check size={18} />} {saved ? "Save changes" : "Sign me up"}
      </button>
      <div className="rsvp-actions">
        {saved && (
          <button type="button" className="text-button" disabled={busy} onClick={() => cancel.mutate({ token: saved.token })}>
            I can't make it
          </button>
        )}
        <button type="button" className="text-button" disabled={busy} onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      <p className="fine-print">Only church leaders see who signed up.</p>
    </form>
  );
}
