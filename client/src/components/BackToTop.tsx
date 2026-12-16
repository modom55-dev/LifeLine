import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";
import { useLocation } from "wouter";

/** A "Back to top" button that appears once someone has scrolled down, above the bottom bar. */
export default function BackToTop() {
  const [path] = useLocation();
  const [show, setShow] = useState(false);
  // Each page opens at its top. Chats handle their own scrolling, and links like #notes go to their section.
  const inChat = /\/groups\/\d+/.test(path);
  useEffect(() => {
    if (!inChat && !window.location.hash) window.scrollTo(0, 0);
  }, [path, inChat]);
  useEffect(() => {
    const check = () => setShow(window.scrollY > 600);
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, []);
  // In a chat the message box sits at the bottom, so the button would cover Send.
  if (!show || inChat) return null;
  return (
    <button
      type="button"
      className="back-to-top no-print"
      onClick={() => {
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
      }}
    >
      <ArrowUp size={20} aria-hidden /> Back to top
    </button>
  );
}
