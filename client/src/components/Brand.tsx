import { APP_IDENTITY } from "@shared/identity";

// Retained for loading states only; the app header uses the LifeLine logo image.
export function Mark({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M7 28V16a9 9 0 0 1 18 0v12"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <path
        d="M15 28V16a9 9 0 0 1 18 0v12"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <path
        d="M7 28h26M20 9v14M15 18h10"
        stroke="currentColor"
        strokeWidth="2"
      />
    </svg>
  );
}
export default function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand brand-lifeline">
      <img
        className="lifeline-logo lifeline-logo-dark"
        src="/brand/lifeline-logo.webp"
        alt={`${APP_IDENTITY.name} — ${APP_IDENTITY.tagline}`}
        width={1200}
        height={273}
      />
      <img
        className="lifeline-logo lifeline-logo-light"
        src="/brand/lifeline-logo-light.webp"
        alt=""
        aria-hidden="true"
        width={1200}
        height={273}
      />
      {!compact && (
        <span className="brand-byline">{APP_IDENTITY.attribution}</span>
      )}
    </div>
  );
}
