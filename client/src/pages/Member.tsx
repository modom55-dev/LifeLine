import { ArrowLeft, LockKeyhole, LogOut, HeartHandshake, Newspaper, Share2, MessageCircleHeart, UserCheck, HandHeart, ALargeSmall, MessagesSquare, Mic, MessageSquareText, CirclePlay } from "lucide-react";
import { toast } from "sonner";
import { setupPushAlerts, shareLifeLine } from "@/lib/native";
import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import ChurchReference from "@/components/ChurchReference";
import Brand from "@/components/Brand";
import BulletinView from "@/components/BulletinView";
import ConnectionCardForm from "@/components/ConnectionCardForm";
import { TextSizePicker, useTextSize } from "@/components/TextSize";
import PrayerWall from "@/components/PrayerWall";
import WantAds from "@/components/WantAds";
import { MobileActionBar, HomeScreenTip } from "@/components/MobileBar";
import { trpc } from "@/lib/trpc";
import Access, { LoadingState, ErrorState } from "./Access";

export default function Member() {
  const [, navigate] = useLocation();
  const [textSize, setTextSize] = useTextSize();
  const [sizing, setSizing] = useState(false);
  const status = trpc.pilot.status.useQuery();
  const data = trpc.bulletin.member.useQuery(undefined, {
    enabled: !!status.data?.hasMemberAccess,
  });
  const utils = trpc.useUtils();
  const pushConfig = trpc.push.config.useQuery(undefined, { staleTime: Infinity });
  // Staff check-in shows only on phones of people the church office designated.
  const staff = trpc.checkin.me.useQuery(undefined, { retry: false });
  // Group chats show once the owner opens them; until then only the owner sees the button.
  const chat = trpc.chat.me.useQuery(undefined, { retry: false });
  // The newest recorded prayer, and text sign-ups once the church has its text number.
  const voice = trpc.voice.list.useQuery(undefined, { retry: false });
  const textNumber = trpc.texts.number.useQuery(undefined, { retry: false });
  const prayer = voice.data?.items[0];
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
          <div className="header-tools">
            <button type="button" aria-expanded={sizing} aria-controls="text-size" onClick={() => setSizing(v => !v)}>
              <ALargeSmall size={24} aria-hidden />
              <span>Text size</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                const result = await shareLifeLine();
                if (result === "copied") toast.success("LifeLine link copied");
                if (result === "failed") toast.error("Sharing isn’t available here.");
              }}
            >
              <Share2 size={22} aria-hidden />
              <span>Share</span>
            </button>
          </div>
        </div>
      </header>
      {sizing && <TextSizePicker size={textSize} onChange={setTextSize} />}
      <main className="member-main">
        {d?.bulletin ? (
          <>
            <HomeScreenTip />
            <div className="member-toolbar no-print">
              <span className="eyebrow">YOUR WEEKLY BULLETIN</span>
              <Link href="/c/wholelife/newsletter" className="button primary newsletter-open">
                <Newspaper size={18} /> Read the newsletter
              </Link>
              <a className="button secondary toolbar-half" href="#prayer-wall">
                <HandHeart size={22} aria-hidden />
                <span>
                  Prayer Wall<small>Share or pray</small>
                </span>
              </a>
              <a className="button secondary toolbar-half" href="sms:+18666557729">
                <MessageCircleHeart size={22} aria-hidden />
                <span>
                  Text a prayer<small>(866) 655-PRAY</small>
                </span>
              </a>
            </div>
            {prayer && (
              <Link href="/c/wholelife/prayer" className="voice-card no-print">
                <CirclePlay size={40} aria-hidden />
                <span>
                  <strong>{prayer.title}</strong>
                  <small>Tap to pray with {prayer.speaker}</small>
                </span>
              </Link>
            )}
            {chat.data && chat.data.state !== "closed" && (
              <Link href="/c/wholelife/groups" className="button secondary group-chats-button no-print">
                <MessagesSquare size={20} /> Group chats
              </Link>
            )}
            {(status.data.isOwner || status.data.isLeader) && (
              <Link href="/voice" className="button secondary group-chats-button no-print">
                <Mic size={20} /> Record a prayer
              </Link>
            )}
            {textNumber.data?.number && (
              <Link href="/c/wholelife/texts" className="button secondary group-chats-button no-print">
                <MessageSquareText size={20} /> Get church texts
              </Link>
            )}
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
      {d?.bulletin && (
        <MobileActionBar givingUrl={d.bulletin.givingUrl} livestreamUrl={d.bulletin.livestreamUrl} />
      )}
      <footer className="member-page-footer no-print">
        Made for community. Built with care.{" "}
        <span>LifeLine · Powered by The O Factor</span>{" "}
        <span>
          <a href="/privacy/">Privacy</a> · <a href="/support/">Support</a>
          {!status.data.isOwner && <> · <a href="/leaders">Leader sign-in</a></>}
        </span>
      </footer>
    </div>
  );
}
