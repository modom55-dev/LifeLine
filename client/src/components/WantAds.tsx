import { useRef, useState } from "react";
import {
  Megaphone,
  Briefcase,
  Search,
  Tag,
  Wrench,
  Mail,
  Phone,
  Plus,
  Send,
  Loader2,
  Check,
  HandHeart,
  ArrowUpRight,
  ShieldCheck,
  ImagePlus,
  X,
  Scale,
  Flag,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { shrinkPhoto } from "@/lib/shrinkPhoto";

type Category = "job" | "looking" | "sale" | "service";
const LABELS: Record<Category, string> = {
  job: "Jobs & positions",
  looking: "Looking for",
  sale: "For sale",
  service: "Services",
};
const ICONS: Record<Category, typeof Briefcase> = {
  job: Briefcase,
  looking: Search,
  sale: Tag,
  service: Wrench,
};
const ORDER: Category[] = ["job", "looking", "sale", "service"];

const empty = {
  category: "job" as Category,
  title: "",
  details: "",
  price: "",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  tithePledge: false,
  rulesAgreed: false,
  disclaimerAgreed: false,
  website: "",
};

const DEFAULT_DISCLAIMER =
  "Want Ads is a free community board for WholeLife members. Ads are posted by individuals, not by WholeLife Community Church. WholeLife does not sell, inspect, guarantee, or take part in any item, service, job, or transaction listed here, and is not responsible for any loss, injury, or dispute that results. Buyers and sellers deal directly with each other and at their own risk. Meet in a public place, never send money before you see an item, and report anything suspicious to the church office.";

export function Disclaimer({ text }: { text: string }) {
  return (
    <p className="ad-disclaimer">
      <Scale size={15} />
      <span>{text}</span>
    </p>
  );
}

export function AdPhotos({ ids, title }: { ids: number[]; title: string }) {
  const viewer = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(0);
  if (!ids?.length) return null;
  return (
    <div className="ad-photos">
      {ids.map((id, i) => (
        <button
          key={id}
          type="button"
          onClick={() => {
            setOpen(i);
            viewer.current?.showModal();
          }}
        >
          <img src={`/api/ads/photo/${id}`} alt={`${title} photo ${i + 1}. Tap to enlarge`} loading="lazy" />
        </button>
      ))}
      <dialog ref={viewer} className="photo-viewer" aria-label={`${title} photo`} onClick={e => e.target === viewer.current && viewer.current?.close()}>
        <form method="dialog">
          <button className="button primary">Close</button>
        </form>
        <img src={`/api/ads/photo/${ids[open] ?? ids[0]}`} alt={`${title} photo ${open + 1}`} />
      </dialog>
    </div>
  );
}

const DEFAULT_RULES = [
  "Nothing violent: no weapons, ammunition or anything meant to harm.",
  "Nothing sexual or adult.",
  "No alcohol, tobacco, vapes, marijuana or drugs.",
  "Nothing illegal, stolen or counterfeit.",
  "No gambling, get-rich-quick or pyramid schemes.",
  "Nothing hateful, crude or disrespectful.",
];

function Guidelines({ rules }: { rules: string[] }) {
  return (
    <div className="ad-rules">
      <strong>
        <ShieldCheck size={16} /> Want Ads guidelines
      </strong>
      <ul>
        {rules.map(r => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <p>Keep it honest and kind. Bishop's team reviews every ad and may decline any post.</p>
    </div>
  );
}

function TitheNote({ givingUrl, percent }: { givingUrl?: string; percent: number }) {
  return (
    <p className="ad-tithe">
      <HandHeart size={15} />
      <span>
        Every sale helps the house of God: the seller gives {percent}% of the sale to support
        WholeLife's ministry.
      {givingUrl && (
        <>
          {" "}
          <a href={givingUrl} target="_blank" rel="noopener noreferrer">
            Give here <ArrowUpRight size={13} />
          </a>
        </>
      )}
      </span>
    </p>
  );
}

function PostForm({ givingUrl, percent, rules, disclaimer, maxPhotos, onDone }: { givingUrl?: string; percent: number; rules: string[]; disclaimer: string; maxPhotos: number; onDone: () => void }) {
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const submit = trpc.ads.submit.useMutation({
    onSuccess: () => {
      setForm(empty);
      setPhotos([]);
      setError("");
    },
    onError: e => setError(e.message),
  });
  const set = <K extends keyof typeof empty>(key: K, value: (typeof empty)[K]) =>
    setForm(f => ({ ...f, [key]: value }));

  if (submit.isSuccess)
    return (
      <div className="connection-done">
        <span className="connection-icon">
          <Check size={22} />
        </span>
        <h3>Thank you. Your ad is in.</h3>
        <p>Bishop's team will review it, and it will show here once it's approved.</p>
        <button className="button secondary" onClick={onDone}>
          Done
        </button>
      </div>
    );

  return (
    <form
      className="ad-form"
      onSubmit={e => {
        e.preventDefault();
        if (!form.contactEmail.trim() && !form.contactPhone.trim()) {
          setError("Please share an email or phone number so people can reach you.");
          return;
        }
        if (!form.disclaimerAgreed) {
          setError("Please confirm you understand that WholeLife is not part of any transaction.");
          return;
        }
        if (!form.rulesAgreed) {
          setError("Please agree to the Want Ads guidelines.");
          return;
        }
        if (form.category === "sale" && !form.tithePledge) {
          setError(`Please check the box to agree to give ${percent}% of the sale to WholeLife.`);
          return;
        }
        submit.mutate({
          ...form,
          title: form.title.trim(),
          details: form.details.trim(),
          price: form.category === "sale" || form.category === "service" ? form.price.trim() : "",
          contactName: form.contactName.trim(),
          contactEmail: form.contactEmail.trim(),
          contactPhone: form.contactPhone.trim(),
          rulesAgreed: true,
          disclaimerAgreed: true,
          photos,
        });
      }}
    >
      <fieldset className="interest-chips">
        <legend>What kind of ad?</legend>
        {ORDER.map(c => (
          <button
            type="button"
            key={c}
            className={form.category === c ? "chip selected" : "chip"}
            aria-pressed={form.category === c}
            onClick={() => set("category", c)}
          >
            {LABELS[c]}
          </button>
        ))}
      </fieldset>
      <label>
        Title
        <input
          value={form.title}
          onChange={e => set("title", e.target.value)}
          maxLength={120}
          placeholder={
            form.category === "job"
              ? "e.g. Part-time office assistant"
              : form.category === "looking"
                ? "e.g. Looking for a used crib"
                : form.category === "sale"
                  ? "e.g. Dining table and 4 chairs"
                  : "e.g. Tax preparation"
          }
          required
        />
      </label>
      <label>
        Details
        <textarea
          value={form.details}
          onChange={e => set("details", e.target.value)}
          maxLength={1500}
          rows={4}
          required
        />
      </label>
      {(form.category === "sale" || form.category === "service") && (
        <label>
          Price <span className="optional">Optional</span>
          <input value={form.price} onChange={e => set("price", e.target.value)} maxLength={40} />
        </label>
      )}
      <div className="ad-photo-picker">
        <span className="picker-label">
          Photos <span className="optional">Optional, up to {maxPhotos}</span>
        </span>
        <div className="ad-photo-row">
          {photos.map((b64, i) => (
            <div className="ad-thumb" key={i}>
              <img src={`data:image/jpeg;base64,${b64}`} alt={`Photo ${i + 1}`} />
              <button
                type="button"
                aria-label={`Remove photo ${i + 1}`}
                onClick={() => setPhotos(p => p.filter((_, j) => j !== i))}
              >
                <X size={14} />
              </button>
            </div>
          ))}
          {photos.length < maxPhotos && (
            <label className="ad-add-photo">
              {photoBusy ? <Loader2 className="spin" size={22} /> : <ImagePlus size={22} />}
              <span>{photoBusy ? "Adding…" : "Add photo"}</span>
              <input
                type="file"
                accept="image/*"
                multiple
                disabled={photoBusy}
                onChange={async e => {
                  const files = Array.from(e.target.files ?? []).slice(0, maxPhotos - photos.length);
                  e.target.value = "";
                  if (!files.length) return;
                  setPhotoBusy(true);
                  setError("");
                  try {
                    const shrunk: string[] = [];
                    for (const f of files) shrunk.push(await shrinkPhoto(f));
                    setPhotos(p => [...p, ...shrunk].slice(0, maxPhotos));
                  } catch (err: any) {
                    setError(err?.message ?? "That photo couldn't be added.");
                  } finally {
                    setPhotoBusy(false);
                  }
                }}
              />
            </label>
          )}
        </div>
      </div>
      <label>
        Your name
        <input
          value={form.contactName}
          onChange={e => set("contactName", e.target.value)}
          maxLength={120}
          autoComplete="name"
          required
        />
      </label>
      <div className="connection-row">
        <label>
          Email
          <input
            type="email"
            value={form.contactEmail}
            onChange={e => set("contactEmail", e.target.value)}
            maxLength={254}
            autoComplete="email"
            inputMode="email"
          />
        </label>
        <label>
          Phone
          <input
            type="tel"
            value={form.contactPhone}
            onChange={e => set("contactPhone", e.target.value)}
            maxLength={40}
            autoComplete="tel"
            inputMode="tel"
          />
        </label>
      </div>
      {form.category === "sale" && (
        <>
          <TitheNote givingUrl={givingUrl} percent={percent} />
          <label className="check-line big">
            <input
              type="checkbox"
              checked={form.tithePledge}
              onChange={e => set("tithePledge", e.target.checked)}
            />
            I agree to give {percent}% of the sale to WholeLife Community Church
          </label>
        </>
      )}
      <Guidelines rules={rules} />
      <Disclaimer text={disclaimer} />
      <label className="check-line big">
        <input
          type="checkbox"
          checked={form.disclaimerAgreed}
          onChange={e => set("disclaimerAgreed", e.target.checked)}
        />
        I understand WholeLife is not part of any sale, job or exchange, and I deal at my own risk
      </label>
      <label className="check-line big">
        <input
          type="checkbox"
          checked={form.rulesAgreed}
          onChange={e => set("rulesAgreed", e.target.checked)}
        />
        My ad follows the Want Ads guidelines
      </label>
      <input
        className="hp-field"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        value={form.website}
        onChange={e => set("website", e.target.value)}
        name="website"
      />
      {error && (
        <p className="connection-error" role="alert">
          {error}
        </p>
      )}
      <button className="button primary wide" disabled={submit.isPending}>
        {submit.isPending ? <Loader2 className="spin" size={17} /> : <Send size={17} />}
        Send my ad for approval
      </button>
      <p className="fine-print center">
        Your name and the contact details you enter will be shown on your ad. Ads stay up
        for 30 days.
      </p>
    </form>
  );
}

const DEFAULT_REPORT_REASONS = [
  "Breaks the Want Ads guidelines",
  "Looks like a scam",
  "Offensive or inappropriate",
  "Something else",
];

/** "Report this ad": a member flags an ad; church leaders are alerted to review it. */
function ReportAd({ id, reasons }: { id: number; reasons: string[] }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const report = trpc.ads.report.useMutation();
  if (report.isSuccess)
    return (
      <p className="ad-report-done" role="status">
        <Check size={16} /> Thank you. Church leaders will review this ad.
      </p>
    );
  if (!open)
    return (
      <button type="button" className="ad-report-link" onClick={() => setOpen(true)}>
        <Flag size={14} /> Report this ad
      </button>
    );
  return (
    <form
      className="ad-report"
      onSubmit={e => {
        e.preventDefault();
        if (!reason) return;
        report.mutate({ id, reason: reason as any, note });
      }}
    >
      <fieldset>
        <legend>What's wrong with this ad?</legend>
        {reasons.map(r => (
          <label key={r} className="ad-report-choice">
            <input
              type="radio"
              name={`report-${id}`}
              value={r}
              checked={reason === r}
              onChange={() => setReason(r)}
            />
            {r}
          </label>
        ))}
      </fieldset>
      <label className="ad-report-note">
        Anything else we should know? (optional)
        <textarea value={note} maxLength={500} rows={2} onChange={e => setNote(e.target.value)} />
      </label>
      {report.error && <p className="connection-error" role="alert">{report.error.message}</p>}
      <div className="ad-report-actions">
        <button type="submit" className="button primary" disabled={!reason || report.isPending}>
          {report.isPending ? <Loader2 size={16} className="spin" /> : <Send size={16} />} Send report
        </button>
        <button type="button" className="button secondary" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function WantAds({ givingUrl }: { givingUrl?: string }) {
  const options = trpc.ads.options.useQuery();
  const list = trpc.ads.list.useQuery();
  const [filter, setFilter] = useState<Category | "all">("all");
  const [posting, setPosting] = useState(false);
  const label = options.data?.label ?? "Want Ads";
  const percent = options.data?.tithePercent ?? 10;
  const rules = options.data?.rules ?? DEFAULT_RULES;
  const disclaimer = options.data?.disclaimer ?? DEFAULT_DISCLAIMER;
  const maxPhotos = options.data?.maxPhotos ?? 3;
  const reportReasons = options.data?.reportReasons ?? DEFAULT_REPORT_REASONS;
  const ads = (list.data ?? []).filter((a: any) => filter === "all" || a.category === filter);

  return (
    <section className="connection-card want-ads no-print" id="ads">
      <div className="connection-heading">
        <span className="connection-icon">
          <Megaphone size={22} />
        </span>
        <div>
          <span className="eyebrow">FROM OUR CHURCH FAMILY</span>
          <h2>{label}</h2>
          <p>
            Jobs and positions, things you're looking for, items for sale, and services
            offered by WholeLife members.
          </p>
        </div>
      </div>
      <blockquote className="ad-scripture">
        “And all that believed were together, and had all things common; and sold their
        possessions and goods, and parted them to all men, as every man had need.”
        <cite>Acts 2:44–45 (KJV)</cite>
      </blockquote>
      <p className="ad-fundraiser">
        <HandHeart size={16} />
        <span>
          When you sell something here, {percent}% of the sale goes to WholeLife. Every sale
          helps support the ministry.
        </span>
      </p>

      {posting ? (
        <PostForm givingUrl={givingUrl} percent={percent} rules={rules} disclaimer={disclaimer} maxPhotos={maxPhotos} onDone={() => setPosting(false)} />
      ) : (
        <>
          <div className="ad-toolbar">
            <div className="interest-chips" role="group" aria-label="Filter ads">
              {(["all", ...ORDER] as const).map(c => (
                <button
                  type="button"
                  key={c}
                  className={filter === c ? "chip selected" : "chip"}
                  aria-pressed={filter === c}
                  onClick={() => setFilter(c)}
                >
                  {c === "all" ? "All" : LABELS[c]}
                </button>
              ))}
            </div>
            <button className="button primary" onClick={() => setPosting(true)}>
              <Plus size={17} /> Post an ad
            </button>
          </div>
          {list.isLoading ? (
            <p className="muted">Loading ads…</p>
          ) : list.error ? (
            <p className="muted">{list.error.message}</p>
          ) : ads.length === 0 ? (
            <p className="muted">
              No ads here yet. Be the first. Tap <strong>Post an ad</strong>.
            </p>
          ) : (
            <div className="ad-list">
              {ads.map((a: any) => {
                const Icon = ICONS[a.category as Category];
                return (
                  <article className="ad-item" key={a.id}>
                    <span className="tag">
                      <Icon size={12} /> {LABELS[a.category as Category]}
                    </span>
                    <h3>
                      {a.title}
                      {a.price && <span className="ad-price"> · {a.price}</span>}
                    </h3>
                    <AdPhotos ids={a.photoIds} title={a.title} />
                    <p>{a.details}</p>
                    <div className="inbox-contact">
                      <strong>{a.contactName}</strong>
                      {a.contactEmail && (
                        <a href={`mailto:${a.contactEmail}`}>
                          <Mail size={15} /> {a.contactEmail}
                        </a>
                      )}
                      {a.contactPhone && (
                        <a href={`tel:${a.contactPhone.replace(/[^+\d]/g, "")}`}>
                          <Phone size={15} /> {a.contactPhone}
                        </a>
                      )}
                    </div>
                    {a.category === "sale" && <TitheNote givingUrl={givingUrl} percent={percent} />}
                    <ReportAd id={a.id} reasons={reportReasons} />
                  </article>
                );
              })}
            </div>
          )}
          <Disclaimer text={disclaimer} />
        </>
      )}
    </section>
  );
}
