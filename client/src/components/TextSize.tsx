import { useEffect, useState } from "react";
import { Check } from "lucide-react";

/** Remembered on this phone. The devotional page reads the same key. */
export const TEXT_SIZE_KEY = "lifeline:text-size";
const SIZES = [
  { value: "1", label: "Standard" },
  { value: "1.18", label: "Larger" },
  { value: "1.36", label: "Largest" },
] as const;
type Size = (typeof SIZES)[number]["value"];

function readSize(): Size {
  try {
    const saved = localStorage.getItem(TEXT_SIZE_KEY);
    return SIZES.find(s => s.value === saved)?.value ?? "1";
  } catch {
    return "1";
  }
}
const apply = (size: Size) => document.documentElement.style.setProperty("--reading-zoom", size);

export function useTextSize() {
  const [size, setSize] = useState<Size>(readSize);
  useEffect(() => apply(size), [size]);
  const change = (next: Size) => {
    setSize(next);
    try {
      localStorage.setItem(TEXT_SIZE_KEY, next);
    } catch {
      /* still applies until the app is closed */
    }
  };
  return [size, change] as const;
}

export function TextSizePicker({ size, onChange }: { size: Size; onChange: (s: Size) => void }) {
  return (
    <div className="text-size-bar no-print" id="text-size" role="group" aria-label="Text size">
      {SIZES.map((s, i) => (
        <button key={s.value} type="button" aria-pressed={size === s.value} onClick={() => onChange(s.value)}>
          <span aria-hidden style={{ fontSize: 18 + i * 7 }}>
            A
          </span>
          <small>
            {size === s.value && <Check size={13} aria-hidden />} {s.label}
          </small>
        </button>
      ))}
    </div>
  );
}
