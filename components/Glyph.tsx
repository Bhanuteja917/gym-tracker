import type { LoaderKind } from "@/lib/types";

const PATHS: Record<LoaderKind, React.ReactNode> = {
  barbell: <path d="M2 12h20M5 7v10M8 5v14M16 5v14M19 7v10" />,
  smith: <path d="M5 3v18M19 3v18M2 12h20M9 8v8M15 8v8" />,
  pin: (
    <>
      <rect x="6" y="3" width="12" height="18" rx="1.5" />
      <path d="M6 9h12M6 13h12M6 17h12M12 3v10" />
    </>
  ),
  cable: (
    <>
      <path d="M4 3v18M4 5h12" />
      <circle cx="18" cy="5" r="2.5" />
      <path d="M18 7.5V14M15 14h6v2a3 3 0 0 1-6 0z" />
    </>
  ),
  dumbbell: <path d="M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12" />,
  bodyweight: (
    <>
      <circle cx="12" cy="4.5" r="2" />
      <path d="M12 7v7M7 10h10M12 14l-3 7M12 14l3 7" />
    </>
  ),
  dial: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 12l4-5" />
    </>
  ),
};

export function Glyph({ kind, size = 22, strokeWidth = 2 }: { kind: LoaderKind; size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[kind]}
    </svg>
  );
}

export function Icon({ d, size = 22 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export const ICON = {
  chevron: "M9 6l6 6-6 6",
  back: "M15 6l-6 6 6 6",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  play: "M7 4l13 8-13 8z",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  check: "M5 12l5 5L20 7",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  cloudOff: "M3 3l18 18M8 17H7a4 4 0 0 1-.9-7.9M10.6 6.2A6 6 0 0 1 18 10h.5a3.5 3.5 0 0 1 2 6.4",
};
