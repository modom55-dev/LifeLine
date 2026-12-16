import { useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { ChevronLeft, House } from "lucide-react";

export const HOME = "/c/wholelife";
const KEY = "lifeline:trail";
type Stop = { path: string; y: number };

// Home-screen apps on iPhone have no Back button, so LifeLine remembers where each person has been.
// Our own list is used instead of the browser's history, which can hold Google's sign-in pages.
const readTrail = (): Stop[] => {
  try {
    const t = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(t) ? t.filter(s => typeof s?.path === "string" && s.path.startsWith("/")) : [];
  } catch {
    return [];
  }
};
const saveTrail = (t: Stop[]) => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(t.slice(-30)));
  } catch {
    /* Without storage, Back goes to the page above. */
  }
};
/** A wrong address: forget it, so Back doesn't return there. */
export const forgetPage = (path: string) => saveTrail(readTrail().filter(s => s.path !== path));

/** Where Back goes when someone opened a page directly, such as from a text. */
export const parentOf = (path: string) =>
  /^\/c\/wholelife\/groups\/\d+/.test(path)
    ? "/c/wholelife/groups"
    : /^\/admin\/./.test(path)
      ? "/admin"
      : /^\/(wall|prayer|signups|voice|front|texts|serving|alerts|staff)\/?$/.test(path)
        ? "/leaders"
        : HOME;
const isHome = (path: string) => path.replace(/\/$/, "") === HOME;
// Pages that only pass people along.
const passing = (path: string) => /^\/(404|access)\/?$/.test(path);

/** Back and Home, at the top of every page except the home page. */
export default function NavBar() {
  const [path, navigate] = useLocation();
  const restore = useRef<number | null>(null);
  useEffect(() => {
    const t = readTrail();
    if (isHome(path)) saveTrail([{ path, y: t[0] && isHome(t[0].path) ? t[0].y : 0 }]);
    else if (!passing(path) && t.at(-1)?.path !== path) saveTrail([...t, { path, y: 0 }]);
    const goal = restore.current;
    restore.current = null;
    let tries = 0;
    let restoring = Boolean(goal);
    // Return people to the spot they left, once the page has loaded that far.
    const timer = goal
      ? setInterval(() => {
          if (document.documentElement.scrollHeight >= goal + window.innerHeight || ++tries > 30) {
            clearInterval(timer);
            window.scrollTo(0, goal);
            restoring = false;
          }
        }, 60)
      : undefined;
    const remember = () => {
      const now = readTrail();
      const last = now.at(-1);
      if (last?.path === path && !restoring) saveTrail([...now.slice(0, -1), { path, y: Math.round(window.scrollY) }]);
    };
    let wait: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      clearTimeout(wait);
      wait = setTimeout(remember, 150);
    };
    // A tap on a link can come before the wait is over.
    document.addEventListener("click", remember, true);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearInterval(timer);
      clearTimeout(wait);
      document.removeEventListener("click", remember, true);
      window.removeEventListener("scroll", onScroll);
    };
  }, [path]);
  if (isHome(path) || path === `${HOME}/preview`) return null;
  const back = () => {
    const t = readTrail();
    if (t.at(-1)?.path === path) t.pop();
    const to = t.at(-1);
    saveTrail(t);
    restore.current = to?.y || null;
    navigate(to?.path ?? parentOf(path));
  };
  return (
    <nav className={`nav-bar no-print ${path === "/" || path.startsWith("/admin") ? "nav-bar-admin" : ""}`} aria-label="Back and home">
      <button type="button" onClick={back}>
        <ChevronLeft size={26} aria-hidden /> Back
      </button>
      <img src="/brand/wholelife-lifeline.webp" alt="" width={1200} height={317} />
      <button type="button" onClick={() => navigate(HOME)}>
        <House size={21} aria-hidden /> Home
      </button>
    </nav>
  );
}
