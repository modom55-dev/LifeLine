import { ArrowLeft, LockKeyhole, LogOut, HeartHandshake, Newspaper, Share2, MessageCircleHeart, UserCheck, HandHeart } from "lucide-react";
import { toast } from "sonner";
import { setupPushAlerts, shareLifeLine } from "@/lib/native";
import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import ChurchReference from "@/components/ChurchReference";
import Brand from "@/components/Brand";
import BulletinView from "@/components/BulletinView";
import ConnectionCardForm from "@/components/ConnectionCardForm";
import PrayerWall from "@/components/PrayerWall";
import WantAds from "@/components/WantAds";
import { MobileActionBar, HomeScreenTip } from "@/components/MobileBar";
import { trpc } from "@/lib/trpc";
import Access, { LoadingState, ErrorState } from "./Access";

export default function Member() {
  const [, navigate] = useLocation();
  const status = trpc.pilot.status.useQuery();
  const data = trpc.bulletin.member.useQuery(undefined, {
    enabled: !!status.data?.hasMemberAccess,
  });
  const utils = trpc.useUtils();
  const pushConfig = trpc.push.config.useQuery(undefined, { staleTime: Infinity });
  // Staff check-in shows only on phones of people the church office designated.
  const staff = trpc.checkin.me.useQuery(undefined, { retry: false });
  const registerPush = trpc.push.register.useMutation();
  const pushOn = pushConfig.data?.registration === true;
  useEffect(() => {
    if (!pushOn) return;
    setupPushAlerts(input => registerPush.mutate(input)).catch(() => {
      /* Alerts are optional; the app works without them. */
    });
    // Run once when alerts are switched on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushOn]);
  const leave = trpc.pilot.leave.useMutation({
    onSuccess: async () => {
      await utils.pilot.status.invalidate();
      utils.bulletin.member.reset();
      navigate("/access");
    },
  });
  if (status.isLoading) return <LoadingState />;
  if (status.error)
    return (
      <ErrorState
        message={status.error.message}
        retry={() => status.refetch()}
      />
    );
  if (!status.data?.hasMemberAccess) return <Access />;
  if (data.isLoading) return <LoadingState />;
  if (data.error)
    return (
      <ErrorState message={data.error.message} retry={() => data.refetch()} />
    );
  const d = data.data;
  return (
    <div className="member-page">
      <header className="member-header no-print">
        <Brand />
        <div className="member-header-actions">
          {status.data.isOwner ? (
            <button className="text-button" onClick={() => navigate("/admin")}>
              <ArrowLeft size={16} /> Owner workspace
            </button>
          ) : status.data.launched ? (
            <a className="text-button" href="#connect">
              <HeartHandshake size={16} /> Connection Card
            </a>
          ) : (
            <button
              className="text-button"
              onClick={() => leave.mutate()}
              disabled={leave.isPending}
            >
              <LogOut size={16} /> Leave pilot
            </button>
          )}
          {!status.data.launched && (
            <span className="pilot-chip">
              <LockKeyhole size={12} /> PRIVATE PILOT
            </span>
          )}
        </div>
      </header>
      <main className="member-main">
        {d?.bulletin ? (
          <>
            <HomeScreenTip />
            <div className="member-toolbar no-print">
              <span className="eyebrow">YOUR WEEKLY BULLETIN</span>
              <Link href="/c/wholelife/newsletter" className="button primary newsletter-open">
                <Newspaper size={18} /> Read the newsletter
              </Link>
              <button
                type="button"
                className="button secondary share-lifeline"
                onClick={async () => {
                  const result = await shareLifeLine();
                  if (result === "copied") toast.success("LifeLine link copied");
                  if (result === "failed") toast.error("Sharing isn’t available here.");
                }}
              >
                <Share2 size={18} /> Share LifeLine
              </button>
              <a className="button secondary" href="#prayer-wall">
                <HandHeart size={18} /> Prayer Wall
              </a>
              <a className="button secondary prayer-line-button" href="sms:+18666557729">
                <MessageCircleHeart size={18} />
                <span className="prayer-text">
                  <span>Text a prayer request</span>
                  <span className="prayer-sep"> · </span>
                  <span className="prayer-num">(866) 655-PRAY</span>
                </span>
              </a>
            </div>
            {staff.data && (
              <Link href="/checkin" className="button primary staff-checkin-button no-print">
                <UserCheck size={18} /> Staff check-in
              </Link>
            )}
            <BulletinView bulletin={d.bulletin} church={d.church} notes signups />
            <PrayerWall />
            <ConnectionCardForm />
            <WantAds givingUrl={d.bulletin.givingUrl} />
            <ChurchReference />
            <MobileActionBar
              givingUrl={d.bulletin.givingUrl}
              livestreamUrl={d.bulletin.livestreamUrl}
            />
          </>
        ) : (
          <section className="empty-state">
            <h1>Sunday is on its way.</h1>
            <p>
              The church owner hasn’t published a bulletin yet. Check back soon.
            </p>
            <button className="button secondary" onClick={() => data.refetch()}>
              Check again
            </button>
          </section>
        )}
      </main>
      <footer className="member-page-footer no-print">
        Made for community. Built with care.{" "}
        <span>LifeLine · Powered by The O Factor</span>{" "}
        <span>
          <a href="/privacy/">Privacy</a> · <a href="/support/">Support</a>
        </span>
      </footer>
    </div>
  );
}
