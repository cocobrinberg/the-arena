// Line icons for items and actions, drawn in the current text colour.

import type { ItemId } from "@/lib/game";

const PATHS: Record<string, string> = {
  fists: "M7.5 11V8.2a1.6 1.6 0 013.2 0V10.5M10.7 10V7a1.6 1.6 0 013.2 0v3.2M13.9 10.2V7.8a1.6 1.6 0 013.2 0V12M17.1 11a1.6 1.6 0 013.1.5V14a7 7 0 01-7 7h-1.5a6 6 0 01-6-6v-2.6a1.7 1.7 0 013.4-.1",
  knives: "M3.5 20.5l4-4M5.6 14.3l4.1 4.1M8.6 15.4L19.8 4.2l.4 4.1-9.4 9.3",
  spear: "M3.5 20.5L16 8M14.2 6.2L20.5 3.5 17.8 9.8 16 8l-1.8-1.8zM6 15.5l2.5 2.5",
  bow: "M5.5 3.5c8.5 1 14 6.5 15 15M5.5 3.5l15 15M3.5 20.5L15.5 8.5M15.5 8.5l-3.6.6M15.5 8.5l-.6 3.6M3.5 20.5l1.8-.2M3.5 20.5l.2-1.8",
  axe: "M4 20.5L15.5 9M12.5 6c2-2.5 6.5-2.8 8.5.3-1.5.6-3 2-3.9 3.7-1.5-.6-3.3-2.3-4.6-4z",
  food: "M14.5 3.5a6 6 0 016 6c0 4-4.3 6.5-7.6 5.3l-3.6 3.6a2.2 2.2 0 11-3.1-3.1l3.6-3.6c-1.2-3.3 1.2-8.2 4.7-8.2z",
  tainted: "M14.5 3.5a6 6 0 016 6c0 4-4.3 6.5-7.6 5.3l-3.6 3.6a2.2 2.2 0 11-3.1-3.1l3.6-3.6c-1.2-3.3 1.2-8.2 4.7-8.2z",
  water: "M9 3.5h6M10 3.5v3.2c-2.8 1-4.5 3.5-4.5 6.3v6.5c0 .8.7 1.5 1.5 1.5h10c.8 0 1.5-.7 1.5-1.5V13c0-2.8-1.7-5.3-4.5-6.3V3.5M5.5 13.5h13",
  medkit: "M3.5 7.5h17v12h-17zM9 7.5v-3h6v3M12 10.5v6M9 13.5h6",
  snare: "M12 3.5a5 5 0 100 10 5 5 0 000-10zM12 13.5v7M8.5 20.5h7M15.5 5l3-1.5",
  cloak: "M9 3.5h6l1.3 3.5L20 20.5H4L7.7 7zM12 6.5v14M9 3.5c0 2 1.3 3 3 3s3-1 3-3",
  hit: "M7.5 11V8.2a1.6 1.6 0 013.2 0V10.5M10.7 10V7a1.6 1.6 0 013.2 0v3.2M13.9 10.2V7.8a1.6 1.6 0 013.2 0V12M17.1 11a1.6 1.6 0 013.1.5V14a7 7 0 01-7 7h-1.5a6 6 0 01-6-6v-2.6a1.7 1.7 0 013.4-.1",
  throw: "M3.5 19c2.5-7.5 8-12 16-12.5M15.5 3l4 3.5-4 3.5",
  dodge: "M3.5 8.5h10a3 3 0 10-3-3M3.5 12.5h14a3 3 0 11-3 3M3.5 16.5h6",
  jump: "M12 20.5V5M5.5 11.5L12 5l6.5 6.5M7 20.5h10",
  rock: "M5 17l1.5-6.5L11 6l6 1.5 3 6-2.5 5-8 1z",
};

export function Icon({ name, size = 22, className = "" }: { name: ItemId | keyof typeof PATHS; size?: number; className?: string }) {
  const d = PATHS[name] ?? PATHS.rock;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d={d} />
      {/* tainted rations look exactly like good ones on purpose */}
    </svg>
  );
}
