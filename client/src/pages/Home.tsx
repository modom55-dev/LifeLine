import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { toast } from "sonner";
import {
  ALargeSmall, BookHeart, BookOpen, CalendarDays, ChevronRight, Church, CirclePlay, GraduationCap, HandCoins, HandHeart, HeartHandshake, House,
  LayoutDashboard, LockKeyhole, MapPin, Megaphone, Menu, MessageCircleHeart, MessagesSquare, MessageSquareText, Mic, MonitorPlay,
  Newspaper, NotebookPen, Share2, UserCheck,
} from "lucide-react";
import type { Bulletin } from "@shared/bulletin";
import { clipFor, DAYS } from "@shared/clips";
import { churchToday, eventKey, takesSignups } from "@shared/events";
import { WHOLELIFE_REFERENCE as church } from "@shared/identity";
import { setupPushAlerts, shareLifeLine } from "@/lib/native";
import { trpc } from "@/lib/trpc";
import Brand from "@/components/Brand";
import BulletinView, { LocalNotes } from "@/components/BulletinView";
import ChurchReference from "@/components/ChurchReference";
import ClipCard from "@/components/ClipCard";
import ConnectionCardForm from "@/components/ConnectionCardForm";
import EventSignup from "@/components/EventSignup";
import { HomeScreenTip } from "@/components/MobileBar";
import PrayerWall from "@/components/PrayerWall";
import { TextSizePicker, useTextSize } from "@/components/TextSize";
import WantAds from "@/components/WantAds";
import Access, { ErrorState, LoadingState } from "./Access";
import Member from "./Member";

const BASE = "/c/wholelife";
const YOUTUBE = "https://www.youtube.com/@Wholelifechurch/streams";
/** Wednesday Bible Class: one Google Meet room, same link every week, open to anyone (no Google account needed). */
const BIBLE_CLASS = "https://meet.google.com/qdj-ndzb-jix";
/** "Tonight" on Wednesdays (church time), otherwise the regular time. */
function classText() {
  const wd = new Date().toLocaleDateString("en-US", { weekday: "long", timeZone: "America/New_York" });
  return wd === "Wednesday" ? "Tonight · room opens 6:50, class 7:00 PM" : "Online Wednesdays · 7:00 PM";
}
const ClassRow = () => <Row href={BIBLE_CLASS} plain icon={GraduationCap} title="Wednesday Bible Class" text={classText()} />;
const DIRECTIONS = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`WholeLife Community Church, ${church.address}`)}`;
type Event = Bulletin["events"][number];

const day = (date: string, options: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", options);
/** The Sunday people are getting ready for: today, if today is Sunday. */
export function nextSunday(today: string) {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
}
const eventLink = (e: Event) => `${BASE}/events#${encodeURIComponent(eventKey(e))}`;

/** Everything a member page needs, or the screen to show in its place. */
function useMember() {
  const status = trpc.pilot.status.useQuery();
  const data = trpc.bulletin.member.useQuery(undefined, { enabled: !!status.data?.hasMemberAccess });
  const stop = status.isLoading ? (
    <LoadingState />
  ) : status.error ? (
    <ErrorState message={status.error.message} retry={() => status.refetch()} />
  ) : !status.data?.hasMemberAccess ? (
    <Access />
  ) : data.isLoading ? (
    <LoadingState />
  ) : data.error ? (
    <ErrorState message={data.error.message} retry={() => data.refetch()} />
  ) : null;
  return { stop, status: status.data, bulletin: data.data?.bulletin ?? null, church: data.data?.church };
}

function Bar({ bulletin }: { bulletin: Bulletin | null }) {
  const [path] = useLocation();
  const at = (p: string) => (path === p ? { "aria-current": "page" as const } : {});
  return (
    <nav className="home-bar no-print" aria-label="Main">
      <Link href={BASE} {...at(BASE)}>
        <House size={25} aria-hidden /> Home
      </Link>
      <Link href={`${BASE}/watch`} {...at(`${BASE}/watch`)}>
        <MonitorPlay size={25} aria-hidden /> Watch
      </Link>
      {bulletin?.givingUrl && (
        <a href={bulletin.givingUrl} target="_blank" rel="noopener noreferrer">
          <HandCoins size={25} aria-hidden /> Give
        </a>
      )}
      <Link href={`${BASE}/pray`} {...at(`${BASE}/pray`)}>
        <HandHeart size={25} aria-hidden /> Prayer
      </Link>
      <Link href={`${BASE}/more`} {...at(`${BASE}/more`)}>
        <Menu size={25} aria-hidden /> More
      </Link>
    </nav>
  );
}

function HomeHeader() {
  const [size, setSize] = useTextSize();
  const [sizing, setSizing] = useState(false);
  return (
    <>
      <header className="member-header no-print">
        <Brand compact />
        <div className="header-tools">
          <button type="button" aria-expanded={sizing} aria-controls="text-size" aria-label="Text size" onClick={() => setSizing(v => !v)}>
            <ALargeSmall size={27} aria-hidden />
          </button>
          <button type="button" aria-label="Share LifeLine" onClick={share}>
            <Share2 size={23} aria-hidden />
          </button>
        </div>
      </header>
      {sizing && <TextSizePicker size={size} onChange={setSize} />}
    </>
  );
}
async function share() {
  const result = await shareLifeLine();
  if (result === "copied") toast.success("LifeLine link copied");
  if (result === "failed") toast.error("Sharing isn’t available here.");
}

function Hero({ bulletin }: { bulletin: Bulletin | null }) {
  const today = churchToday();
  const sunday = nextSunday(today);
  const event = bulletin?.events.find(e => e.date === sunday && takesSignups(e, today));
  const message = bulletin?.serviceDate === sunday ? bulletin : null;
  const time = message?.serviceTime || event?.time || church.officialSundayTime;
  return (
    <section className="home-hero">
      <img src="/home/hero.webp" alt="Bishop Odom praying at WholeLife Community Church" width={1170} height={858} />
      <div>
        <p className="home-when">
          {sunday === today ? "Today" : `This Sunday, ${day(sunday, { month: "short", day: "numeric" })}`} at {time}
        </p>
        <h1>{event?.title ?? message?.sermonTitle ?? "Worship with us"}</h1>
        {event?.description ? (
          <p className="home-about">{event.description}</p>
        ) : message ? (
          <p className="home-about">{[message.speaker && `With ${message.speaker}`, message.scripture].filter(Boolean).join(" · ")}</p>
        ) : (
          <p className="home-about">You’re welcome here, just as you are.</p>
        )}
        <div className="home-actions">
          {event && (
            <Link href={eventLink(event)} className="home-go">
              I’m coming
            </Link>
          )}
          <a href={DIRECTIONS} target="_blank" rel="noopener noreferrer" className={event ? "home-go line" : "home-go"}>
            <MapPin size={20} aria-hidden /> Directions
          </a>
        </div>
      </div>
    </section>
  );
}

const Heading = ({ children, href, link = "See all" }: { children: ReactNode; href: string; link?: string }) => (
  <div className="home-heading">
    <h2>{children}</h2>
    <Link href={href}>{link}</Link>
  </div>
);
function Row({ href, icon: Icon, title, text, plain }: { href: string; icon: typeof House; title: string; text: string; plain?: boolean }) {
  const inside = (
    <>
      <span className="home-icon" aria-hidden>
        <Icon size={25} />
      </span>
      <span>
        <strong>{title}</strong>
        <small>{text}</small>
      </span>
      <ChevronRight size={22} aria-hidden />
    </>
  );
  // Phone links and pages outside the app need an ordinary link.
  return plain ? (
    <a href={href} className="home-row">
      {inside}
    </a>
  ) : (
    <Link href={href} className="home-row">
      {inside}
    </Link>
  );
}

function FrontPage({ preview = false }: { preview?: boolean }) {
  const [, navigate] = useLocation();
  const m = useMember();
  const front = trpc.front.get.useQuery();
  const utils = trpc.useUtils();
  const turnOn = trpc.front.setOn.useMutation({
    onSuccess: () => {
      setPreviewing(false);
      utils.front.invalidate();
      toast.success("The new front page is on for everyone.");
      navigate(BASE);
    },
    onError: e => toast.error(e.message),
  });
  const voice = trpc.voice.list.useQuery(undefined, { retry: false });
  const texts = trpc.texts.number.useQuery(undefined, { retry: false });
  const chat = trpc.chat.me.useQuery(undefined, { retry: false });
  const staff = trpc.checkin.me.useQuery(undefined, { retry: false });
  const push = trpc.push.config.useQuery(undefined, { staleTime: Infinity });
  const register = trpc.push.register.useMutation();
  const pushOn = push.data?.registration === true;
  useEffect(() => {
    if (!pushOn) return;
    setupPushAlerts(input => register.mutate(input)).catch(() => {
      /* Alerts are optional; the app works without them. */
    });
    // Run once when alerts are switched on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushOn]);
  if (m.stop) return m.stop;
  const today = churchToday();
  const prayer = voice.data?.items[0];
  const clips = front.data?.clips ?? [];
  const clip = clipFor(clips, today);
  const coming = [...(m.bulletin?.events ?? [])].filter(e => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const sunday = nextSunday(today);
  // The Sunday event is already at the top of the page.
  const events = coming.filter(e => !(e.date === sunday && takesSignups(e, today))).slice(0, 3);
  return (
    <div className="member-page home-page">
      {preview && (
        <aside className="home-preview">
          <p>
            <strong>Preview.</strong> {front.data?.on ? "This page is on for everyone." : "Members still see the earlier front page."}
          </p>
          {m.status?.isOwner && !front.data?.on && (
            <button type="button" disabled={turnOn.isPending} onClick={() => turnOn.mutate({ on: true })}>
              Turn on for everyone
            </button>
          )}
          <button
            type="button"
            className="plain"
            onClick={() => {
              setPreviewing(false);
              navigate("/front");
            }}
          >
            Leave preview
          </button>
        </aside>
      )}
      <HomeHeader />
      <main className="member-main">
        <Hero bulletin={m.bulletin} />
        <div className="home-body">
          <nav className="home-tiles" aria-label="Quick links">
            <Link href={`${BASE}/pray`}>
              <HandHeart size={27} aria-hidden /> Prayer
            </Link>
            <Link href={`${BASE}/events`}>
              <CalendarDays size={27} aria-hidden /> Events
            </Link>
            <Link href={`${BASE}/ads`}>
              <Megaphone size={27} aria-hidden /> Want Ads
            </Link>
            <Link href={`${BASE}/notes`}>
              <NotebookPen size={27} aria-hidden /> Notes
            </Link>
          </nav>
          <HomeScreenTip />
          {prayer && (
            <Link href={`${BASE}/prayer`} className="home-prayer">
              <CirclePlay size={52} aria-hidden />
              <span>
                <strong>{prayer.title}</strong>
                <small>Tap to pray with {prayer.speaker}</small>
              </span>
            </Link>
          )}
          {clip && (
            <section>
              <Heading href={`${BASE}/watch`} link="More videos">
                Today’s video
              </Heading>
              <ClipCard key={`${clip.videoId}${clip.startAt}`} clip={clip} from="WholeLife" />
            </section>
          )}
          {events.length > 0 && (
            <section>
              <Heading href={`${BASE}/events`}>Coming up</Heading>
              <div className="home-events">
                {events.map(e => (
                  <Link key={eventKey(e)} href={eventLink(e)}>
                    <span className="home-date" aria-hidden>
                      <small>{day(e.date, { month: "short" })}</small>
                      {day(e.date, { day: "numeric" })}
                    </span>
                    <span>
                      <strong>{e.title}</strong>
                      <small>{[day(e.date, { weekday: "long" }), e.time].filter(Boolean).join(", ")}</small>
                    </span>
                    <ChevronRight size={22} aria-hidden />
                  </Link>
                ))}
              </div>
            </section>
          )}
          <div className="home-rows">
            <ClassRow />
            {staff.data && <Row href="/checkin" icon={UserCheck} title="Staff check-in" text="Check in or out" />}
            {chat.data && chat.data.state !== "closed" && <Row href={`${BASE}/groups`} icon={MessagesSquare} title="Group chats" text="Talk with your ministry" />}
            <Row href={`${BASE}/bulletin`} icon={BookOpen} title="This week’s bulletin" text="Message, scripture and news" />
            <Row href="/devotional/" plain icon={BookHeart} title="Your Weekly Devotions" text="A reading for each day" />
            {texts.data?.number && <Row href={`${BASE}/texts`} icon={MessageSquareText} title="Get church texts" text="News and prayer by text" />}
          </div>
          <section className="home-new">
            <img src="/home/worship.webp" alt="Worship at WholeLife" width={900} height={513} loading="lazy" />
            <div>
              <h2>New to WholeLife?</h2>
              <p>We’d love to meet you. Tell us a little about yourself and we’ll be in touch.</p>
              <Link href={`${BASE}/connect`} className="home-go white">
                Fill out a Connection Card
              </Link>
            </div>
          </section>
          <footer className="home-foot">
            <strong>WholeLife Community Church</strong>
            <a href={DIRECTIONS} target="_blank" rel="noopener noreferrer">
              {church.address}
            </a>
            <span>
              <a href="/privacy/">Privacy</a> · <a href="/support/">Support</a>
              {!m.status?.isOwner && (
                <>
                  {" "}
                  · <a href="/leaders">Leader sign-in</a>
                </>
              )}
            </span>
            <span>LifeLine · Powered by The O Factor</span>
          </footer>
        </div>
      </main>
      <Bar bulletin={m.bulletin} />
    </div>
  );
}

// While someone is previewing, Home brings them back to the new page until they leave the preview.
const PREVIEW_KEY = "lifeline:front-preview";
const setPreviewing = (on: boolean) => {
  try {
    if (on) sessionStorage.setItem(PREVIEW_KEY, "1");
    else sessionStorage.removeItem(PREVIEW_KEY);
  } catch {
    /* the preview address still works */
  }
};
const isPreviewing = () => {
  try {
    return sessionStorage.getItem(PREVIEW_KEY) === "1";
  } catch {
    return false;
  }
};

/** Links people already have, such as /c/wholelife#connect, go to the page that section moved to. */
const MOVED: Record<string, string> = { "#connect": "connect", "#ads": "ads", "#notes": "notes", "#prayer-wall": "pray" };
export function HomePage() {
  const [, navigate] = useLocation();
  const front = trpc.front.get.useQuery();
  const on = front.data?.on === true;
  const moved = on ? (MOVED[window.location.hash] ?? (new URLSearchParams(window.location.search).get("interest") ? "connect" : undefined)) : undefined;
  useEffect(() => {
    if (moved) navigate(`${BASE}/${moved}${window.location.search}`, { replace: true });
  }, [moved, navigate]);
  if (front.isLoading || moved) return <LoadingState />;
  // If the setting can't be read, the earlier page still works.
  return on ? <FrontPage /> : isPreviewing() ? <FrontPage preview /> : <Member />;
}
export function PreviewPage() {
  useEffect(() => setPreviewing(true), []);
  return <FrontPage preview />;
}

/** A page under the front page: Back and Home on top, the same bar at the bottom. */
function Page({ children }: { children: (m: { bulletin: Bulletin; church: NonNullable<ReturnType<typeof useMember>["church"]>; status: NonNullable<ReturnType<typeof useMember>["status"]> }) => ReactNode }) {
  useTextSize();
  const m = useMember();
  if (m.stop) return m.stop;
  return (
    <div className="member-page home-page home-sub">
      <main className="member-main">
        {m.bulletin && m.church && m.status ? (
          children({ bulletin: m.bulletin, church: m.church, status: m.status })
        ) : (
          <section className="empty-state">
            <h1>Sunday is on its way.</h1>
            <p>This week’s bulletin hasn’t been posted yet. Check back soon.</p>
          </section>
        )}
      </main>
      <Bar bulletin={m.bulletin} />
    </div>
  );
}

export const EventsPage = () => (
  <Page>
    {({ bulletin }) => <EventList events={bulletin.events} />}
  </Page>
);
function EventList({ events }: { events: Event[] }) {
  const today = churchToday();
  const list = events.filter(e => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);
  return (
    <section className="document-section">
      <h1 className="home-title">Events</h1>
      {list.map(e => (
        <div className="event" key={eventKey(e)} id={eventKey(e)}>
          <div className="event-date">
            <span>{day(e.date, { month: "short" })}</span>
            <strong>{day(e.date, { day: "numeric" })}</strong>
          </div>
          <div>
            <h3>{e.title}</h3>
            <p className="event-meta">{[day(e.date, { weekday: "long" }), e.time, e.location].filter(Boolean).join(" · ")}</p>
            <p>{e.description}</p>
            <EventSignup event={e} />
          </div>
        </div>
      ))}
      {!list.length && <p>No events are listed right now. Check back soon.</p>}
    </section>
  );
}
export const ConnectPage = () => <Page>{() => <ConnectionCardForm />}</Page>;
export const AdsPage = () => <Page>{({ bulletin }) => <WantAds givingUrl={bulletin.givingUrl} />}</Page>;
export const NotesPage = () => <Page>{({ bulletin, church }) => <LocalNotes bulletin={bulletin} church={church} />}</Page>;
export const BulletinPage = () => <Page>{({ bulletin, church }) => <BulletinView bulletin={bulletin} church={church} signups />}</Page>;
export const PrayPage = () => (
  <Page>
    {() => (
      <>
        <h1 className="home-title">Prayer</h1>
        <PrayerLinks />
        <PrayerWall />
      </>
    )}
  </Page>
);
function PrayerLinks() {
  const voice = trpc.voice.list.useQuery(undefined, { retry: false });
  const latest = voice.data?.items[0];
  return (
    <div className="home-rows">
      {latest && <Row href={`${BASE}/prayer`} icon={CirclePlay} title={latest.title} text={`Pray with ${latest.speaker}`} />}
      <Row href="sms:+18666557729" plain icon={MessageCircleHeart} title="Text a prayer request" text="(866) 655-PRAY" />
    </div>
  );
}

export const WatchPage = () => <Page>{({ bulletin }) => <Videos live={bulletin.livestreamUrl} />}</Page>;
function Videos({ live }: { live: string }) {
  const front = trpc.front.get.useQuery();
  const clips = front.data?.clips ?? [];
  const now = clipFor(clips, churchToday());
  const list = now ? [now, ...clips.filter(c => c !== now)] : [];
  return (
    <>
      <h1 className="home-title">Watch</h1>
      <div className="home-rows">
        {live && <Row href={live} plain icon={MonitorPlay} title="Join the livestream" text="Sundays at 11:00 AM" />}
        <ClassRow />
        <Row href={YOUTUBE} plain icon={Church} title="Full services" text="On our YouTube channel" />
      </div>
      <h2 className="home-second">Short moments</h2>
      <div className="home-clips">
        {list.map((c, i) => (
          <ClipCard key={`${c.videoId}${c.startAt}`} clip={c} from={i === 0 ? "Today" : DAYS[c.day]} />
        ))}
      </div>
    </>
  );
}

export const MorePage = () => (
  <Page>
    {({ status }) => (
      <>
        <h1 className="home-title">More</h1>
        <MoreLinks leader={status.isOwner || status.isLeader} owner={status.isOwner} />
        <ChurchReference />
      </>
    )}
  </Page>
);
function MoreLinks({ leader, owner }: { leader: boolean; owner: boolean }) {
  const [size, setSize] = useTextSize();
  const chat = trpc.chat.me.useQuery(undefined, { retry: false });
  const staff = trpc.checkin.me.useQuery(undefined, { retry: false });
  const texts = trpc.texts.number.useQuery(undefined, { retry: false });
  return (
    <div className="home-rows">
      {owner && <Row href="/admin" icon={LayoutDashboard} title="Owner workspace" text="Bulletin, cards and settings" />}
      {leader && <Row href="/leaders" icon={LockKeyhole} title="Leader pages" text="Prayer wall, texts and sign-ups" />}
      {leader && <Row href="/voice" icon={Mic} title="Record a prayer" text="Monday and Friday prayers" />}
      {staff.data && <Row href="/checkin" icon={UserCheck} title="Staff check-in" text="Check in or out" />}
      {chat.data && chat.data.state !== "closed" && <Row href={`${BASE}/groups`} icon={MessagesSquare} title="Group chats" text="Talk with your ministry" />}
      <ClassRow />
      <Row href={`${BASE}/bulletin`} icon={BookOpen} title="This week’s bulletin" text="Message, scripture and news" />
      <Row href={`${BASE}/newsletter`} icon={Newspaper} title="Newsletter" text="This week at WholeLife" />
      <Row href="/devotional/" plain icon={BookHeart} title="Your Weekly Devotions" text="A reading for each day" />
      <Row href={`${BASE}/connect`} icon={HeartHandshake} title="Connection Card" text="Say hello or ask for prayer" />
      {texts.data?.number && <Row href={`${BASE}/texts`} icon={MessageSquareText} title="Get church texts" text="News and prayer by text" />}
      <button type="button" className="home-row" onClick={share}>
        <span className="home-icon" aria-hidden>
          <Share2 size={24} />
        </span>
        <span>
          <strong>Share LifeLine</strong>
          <small>Send it to a friend</small>
        </span>
      </button>
      <h2 className="home-second">Text size</h2>
      <TextSizePicker size={size} onChange={setSize} />
    </div>
  );
}
