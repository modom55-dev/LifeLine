import { Megaphone, Check, Trash2, Mail, Phone, HandHeart, Flag } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { LoadingState, ErrorState } from "./Access";
import { AdPhotos } from "@/components/WantAds";

const LABELS: Record<string, string> = {
  job: "Jobs & positions",
  looking: "Looking for",
  sale: "For sale",
  service: "Services",
};
const when = (d: Date | string) =>
  new Date(d).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export default function AdsAdmin() {
  const query = trpc.ads.queue.useQuery();
  const utils = trpc.useUtils();
  const refresh = async () => {
    await utils.ads.queue.invalidate();
    await utils.ads.pending.invalidate();
    await utils.ads.list.invalidate();
  };
  const approve = trpc.ads.approve.useMutation({ onSuccess: refresh });
  const remove = trpc.ads.remove.useMutation({ onSuccess: refresh });
  const keep = trpc.ads.keep.useMutation({ onSuccess: refresh });
  if (query.isLoading) return <LoadingState />;
  if (query.error)
    return <ErrorState message={query.error.message} retry={() => query.refetch()} />;
  const ads = query.data ?? [];
  const now = Date.now();
  const pending = ads.filter((a: any) => a.status === "pending");
  const live = ads.filter(
    (a: any) => a.status === "approved" && a.expiresAt && new Date(a.expiresAt).getTime() > now
  );
  const reported = live.filter((a: any) => a.reportedAt);
  const busy = approve.isPending || remove.isPending || keep.isPending;

  const row = (a: any, isPending: boolean) => (
    <article key={a.id} className={`inbox-card ${isPending ? "unread" : ""}`}>
      <div className="inbox-detail">
        <p className="inbox-tags">
          <span className="tag">{LABELS[a.category]}</span>
          {!isPending && a.reportedAt && (
            <span className="tag reported-tag">
              <Flag size={12} /> Reported {a.reportCount > 1 ? `${a.reportCount} times` : ""}
            </span>
          )}
          <span className="inbox-when">
            {isPending ? `Sent ${when(a.createdAt)}` : `Showing until ${when(a.expiresAt)}`}
          </span>
        </p>
        <h3>
          {a.title}
          {a.price ? ` · ${a.price}` : ""}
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
        {a.category === "sale" && (
          <p className="fine-print">
            <HandHeart size={13} /> Agreed to give 10% of the sale to WholeLife:{" "}
            {a.tithePledge ? "Yes" : "No"}
          </p>
        )}
        <div className="ad-actions">
          {isPending && (
            <button
              className="button primary"
              disabled={busy}
              onClick={() => approve.mutate({ id: a.id })}
            >
              <Check size={16} /> Approve and show
            </button>
          )}
          {!isPending && a.reportedAt && (
            <button
              className="button primary"
              disabled={busy}
              onClick={() => keep.mutate({ id: a.id })}
            >
              <Check size={16} /> Keep it up
            </button>
          )}
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => remove.mutate({ id: a.id })}
          >
            <Trash2 size={16} /> {isPending ? "Decline" : "Take down"}
          </button>
        </div>
      </div>
    </article>
  );

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">FROM OUR CHURCH FAMILY</span>
          <h1>Want Ads</h1>
          <p>
            Members post jobs, things they're looking for, items for sale and services. Nothing
            shows on the app until you approve it. Approved ads stay up for 30 days.
          </p>
          <p className="fine-print">
            Not allowed: anything violent or weapons; sexual or adult content; alcohol, tobacco,
            vapes or drugs; illegal, stolen or counterfeit items; gambling or get-rich-quick
            schemes; anything hateful or crude. Decline anything that doesn't fit.
          </p>
        </div>
      </div>
      {reported.length > 0 && (
        <>
          <h2 className="ad-admin-heading">Reported by members ({reported.length})</h2>
          <p className="fine-print">
            These ads are still showing. Keep them up, or take them down.
          </p>
          <div className="card-inbox">{reported.map((a: any) => row(a, false))}</div>
        </>
      )}
      <h2 className="ad-admin-heading">Waiting for approval ({pending.length})</h2>
      {pending.length === 0 ? (
        <section className="empty-state">
          <Megaphone size={30} />
          <p>No ads waiting. New posts appear here and your team is alerted.</p>
        </section>
      ) : (
        <div className="card-inbox">{pending.map((a: any) => row(a, true))}</div>
      )}
      <h2 className="ad-admin-heading">Showing now ({live.length})</h2>
      {live.length === 0 ? (
        <p className="muted">No ads are showing right now.</p>
      ) : (
        <div className="card-inbox">{live.map((a: any) => row(a, false))}</div>
      )}
    </>
  );
}
