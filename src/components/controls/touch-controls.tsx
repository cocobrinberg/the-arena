"use client";

// On-screen controls in the style of mobile sports games: a floating
// joystick under the left thumb (hold it pushed to sprint), four round
// action buttons under the right thumb, and an inventory bar along the bottom.

import { useEffect, useRef, useState } from "react";

export const SPRINT_AFTER_MS = 550;

export function useIsTouch() {
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    // Any touchscreen gets on-screen controls (phones, tablets, touch laptops).
    const t = window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
    if (t) queueMicrotask(() => setTouch(true));
  }, []);
  return touch;
}

// ------------------------------------------------------------- joystick

export function Joystick({
  onMove,
}: {
  // x, y in -1..1 (y down is positive); sprint once it's been held pushed.
  onMove: (x: number, y: number, sprint: boolean) => void;
}) {
  const zone = useRef<HTMLDivElement>(null);
  const [base, setBase] = useState<{ x: number; y: number } | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [sprint, setSprint] = useState(false);
  const pointer = useRef<number | null>(null);
  const pushedSince = useRef<number | null>(null);
  const sprintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef({ x: 0, y: 0 });
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const onMoveRef = useRef(onMove);
  useEffect(() => {
    onMoveRef.current = onMove;
  }, [onMove]);
  const R = 56;

  const stopSprintTimer = () => {
    if (sprintTimer.current) clearTimeout(sprintTimer.current);
    sprintTimer.current = null;
  };

  const update = (clientX: number, clientY: number, origin: { x: number; y: number }) => {
    let dx = clientX - origin.x;
    let dy = clientY - origin.y;
    const d = Math.hypot(dx, dy);
    if (d > R) {
      dx = (dx / d) * R;
      dy = (dy / d) * R;
    }
    setKnob({ x: dx, y: dy });
    const nx = dx / R;
    const ny = dy / R;
    last.current = { x: nx, y: ny };
    const pushed = Math.hypot(nx, ny) > 0.35;
    if (pushed && pushedSince.current === null) {
      pushedSince.current = performance.now();
      stopSprintTimer();
      sprintTimer.current = setTimeout(() => {
        setSprint(true);
        onMoveRef.current(last.current.x, last.current.y, true);
      }, SPRINT_AFTER_MS);
    } else if (!pushed) {
      pushedSince.current = null;
      stopSprintTimer();
      setSprint(false);
    }
    const sprinting = pushed && pushedSince.current !== null && performance.now() - pushedSince.current >= SPRINT_AFTER_MS;
    onMoveRef.current(nx, ny, sprinting);
  };

  const release = () => {
    pointer.current = null;
    pushedSince.current = null;
    stopSprintTimer();
    setBase(null);
    setKnob({ x: 0, y: 0 });
    setSprint(false);
    onMoveRef.current(0, 0, false);
  };

  useEffect(() => () => stopSprintTimer(), []);

  const angle = Math.atan2(knob.y, knob.x);
  const strength = Math.hypot(knob.x, knob.y) / R;
  const shown = base ?? null;

  return (
    <div
      ref={zone}
      className="absolute left-0 bottom-0 w-[46%] h-[62%] pointer-events-auto touch-none select-none"
      onPointerDown={(e) => {
        if (pointer.current !== null) return;
        e.preventDefault();
        pointer.current = e.pointerId;
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        const rect = zone.current!.getBoundingClientRect();
        // Keep the whole stick on screen.
        const x = Math.max(rect.left + R + 12, Math.min(rect.right - R - 12, e.clientX));
        const y = Math.max(rect.top + R + 12, Math.min(rect.bottom - R - 12, e.clientY));
        const origin = { x, y };
        setBase({ x: x - rect.left, y: y - rect.top });
        originRef.current = origin;
        update(e.clientX, e.clientY, origin);
      }}
      onPointerMove={(e) => {
        if (pointer.current !== e.pointerId) return;
        if (originRef.current) update(e.clientX, e.clientY, originRef.current);
      }}
      onPointerUp={(e) => pointer.current === e.pointerId && release()}
      onPointerCancel={(e) => pointer.current === e.pointerId && release()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className="absolute -translate-x-1/2 -translate-y-1/2 transition-opacity"
        style={{
          left: shown ? shown.x : 110,
          top: shown ? shown.y : "calc(100% - 110px)",
          opacity: shown ? 0.7 : 0.3,
        }}
      >
        {/* base */}
        <div
          className="relative rounded-full"
          style={{
            width: R * 2 + 28,
            height: R * 2 + 28,
            background: "radial-gradient(circle at 50% 45%, rgba(255,255,255,0.10), rgba(255,255,255,0.03) 60%, rgba(0,0,0,0.12))",
            border: `3px solid ${sprint ? "rgba(251,146,60,0.9)" : "rgba(255,255,255,0.35)"}`,
            boxShadow: sprint ? "0 0 24px rgba(251,146,60,0.6), inset 0 0 18px rgba(251,146,60,0.35)" : "inset 0 0 18px rgba(0,0,0,0.4)",
          }}
        >
          {/* direction arrow around the rim */}
          {strength > 0.2 && (
            <div
              className="absolute inset-0"
              style={{ transform: `rotate(${angle}rad)` }}
            >
              <div
                className="absolute top-1/2 -translate-y-1/2"
                style={{
                  right: -4,
                  width: 0,
                  height: 0,
                  borderTop: "12px solid transparent",
                  borderBottom: "12px solid transparent",
                  borderLeft: `16px solid ${sprint ? "#fb923c" : "#fde68a"}`,
                  filter: "drop-shadow(0 0 4px rgba(0,0,0,0.6))",
                }}
              />
            </div>
          )}
          {/* knob */}
          <div
            className="absolute left-1/2 top-1/2 rounded-full flex items-center justify-center"
            style={{
              width: 62,
              height: 62,
              transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))`,
              background: sprint
                ? "radial-gradient(circle at 35% 30%, #fed7aa, #f97316 55%, #9a3412)"
                : "radial-gradient(circle at 35% 30%, #ffffff, #d4d4d8 55%, #71717a)",
              boxShadow: "0 6px 14px rgba(0,0,0,0.5), inset 0 -4px 8px rgba(0,0,0,0.25)",
            }}
          >
            {sprint && <span className="text-[10px] font-black text-white tracking-wider drop-shadow">SPRINT</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

// ----------------------------------------------------------- action pad

export type PadButtonSpec = {
  icon: string;
  label: string;
  onPress: (down: boolean) => void;
  tone?: "gold" | "red" | "blue" | "green";
  disabled?: boolean;
};

const TONES = {
  gold: ["#fde68a", "#f59e0b", "#92400e"],
  red: ["#fecaca", "#ef4444", "#7f1d1d"],
  blue: ["#bfdbfe", "#3b82f6", "#1e3a8a"],
  green: ["#bbf7d0", "#22c55e", "#14532d"],
} as const;

function RoundButton({ spec, size }: { spec: PadButtonSpec; size: number }) {
  const [down, setDown] = useState(false);
  const [hi, mid, lo] = TONES[spec.tone ?? "gold"];
  const set = (d: boolean) => {
    setDown(d);
    spec.onPress(d);
  };
  return (
    <button
      type="button"
      aria-label={spec.label}
      disabled={spec.disabled}
      onPointerDown={(e) => {
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        set(true);
      }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onContextMenu={(e) => e.preventDefault()}
      className="relative rounded-full flex flex-col items-center justify-center select-none touch-none pointer-events-auto disabled:opacity-40"
      style={{
        width: size,
        height: size,
        transform: down ? "scale(0.92)" : "scale(1)",
        transition: "transform 60ms",
        background: `radial-gradient(circle at 35% 28%, ${hi}, ${mid} 55%, ${lo})`,
        border: "3px solid rgba(255,255,255,0.55)",
        boxShadow: down
          ? `0 0 22px ${mid}, inset 0 4px 10px rgba(0,0,0,0.35)`
          : "0 6px 14px rgba(0,0,0,0.55), inset 0 -5px 10px rgba(0,0,0,0.25)",
        opacity: down ? 0.8 : 0.5,
      }}
    >
      <span className="leading-none drop-shadow" style={{ fontSize: size * 0.36 }}>{spec.icon}</span>
      <span
        className="font-black uppercase text-white leading-none mt-0.5 tracking-wide"
        style={{ fontSize: Math.max(9, size * 0.14), textShadow: "0 1px 2px rgba(0,0,0,0.8)" }}
      >
        {spec.label}
      </span>
    </button>
  );
}

// The four buttons sit in a diamond: right, left, top, bottom.
export function ActionPad({
  right, left, top, bottom,
}: { right: PadButtonSpec; left: PadButtonSpec; top: PadButtonSpec; bottom: PadButtonSpec }) {
  const big = 76;
  const small = 64;
  return (
    <div className="absolute right-3 bottom-16 sm:right-6 w-[220px] h-[200px] pointer-events-none">
      <div className="absolute right-0 top-1/2 -translate-y-1/2"><RoundButton spec={right} size={big} /></div>
      <div className="absolute left-0 top-1/2 -translate-y-1/2"><RoundButton spec={left} size={big} /></div>
      <div className="absolute left-1/2 top-0 -translate-x-1/2"><RoundButton spec={top} size={small} /></div>
      <div className="absolute left-1/2 bottom-0 -translate-x-1/2"><RoundButton spec={bottom} size={small} /></div>
    </div>
  );
}

// -------------------------------------------------------- inventory bar

export type InvSlot = {
  key: string;
  emoji: string;
  name: string;
  note?: string; // small tag, e.g. "x2" or "worn"
  dim?: boolean; // can't be used right now
  burning?: boolean;
};

export function InventoryBar({
  slots, selected, onSelect, capacity = 6, hint,
}: {
  slots: InvSlot[];
  selected: string | null;
  onSelect: (key: string) => void;
  capacity?: number;
  hint?: string;
}) {
  const empty = Math.max(0, capacity - slots.length);
  const current = slots.find((s) => s.key === selected);
  return (
    <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 pointer-events-none max-w-[calc(100%-1rem)]">
      <div className="text-[11px] font-bold text-white/90 bg-black/30 rounded-full px-3 py-0.5 whitespace-nowrap">
        {current ? `${current.emoji} ${current.name}${current.note ? ` · ${current.note}` : ""}` : hint ?? "Tap an item to select it"}
      </div>
      <div
        className="flex gap-1.5 p-1.5 rounded-2xl pointer-events-auto"
        style={{ background: "linear-gradient(180deg, rgba(24,24,27,0.35), rgba(0,0,0,0.45))", border: "2px solid rgba(255,255,255,0.15)" }}
      >
        {slots.map((s) => {
          const on = s.key === selected;
          return (
            <button
              key={s.key}
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                onSelect(s.key);
              }}
              className={`relative w-11 h-11 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center text-2xl touch-none select-none ${
                s.burning ? "animate-pulse" : ""
              }`}
              style={{
                background: on
                  ? "radial-gradient(circle at 50% 30%, rgba(253,230,138,0.45), rgba(245,158,11,0.25))"
                  : "rgba(255,255,255,0.04)",
                border: on ? "2px solid #fbbf24" : s.burning ? "2px solid #f97316" : "2px solid rgba(255,255,255,0.12)",
                boxShadow: on ? "0 0 12px rgba(251,191,36,0.6)" : "none",
                opacity: s.dim ? 0.45 : 1,
              }}
              aria-label={s.name}
              aria-pressed={on}
            >
              <span className={s.burning ? "drop-shadow-[0_0_6px_#f97316]" : ""}>{s.emoji}</span>
              {s.burning && <span className="absolute -top-2 -right-1 text-base">🔥</span>}
              {s.note && (
                <span className="absolute bottom-0 right-0.5 text-[9px] font-black text-amber-200">{s.note}</span>
              )}
            </button>
          );
        })}
        {Array.from({ length: empty }, (_, i) => (
          <div key={`e${i}`} className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl border-2 border-dashed border-white/10" />
        ))}
      </div>
    </div>
  );
}

// --------------------------------------------------------- landscape only

// Phones play sideways. Tries to lock the screen to landscape (works where
// the browser allows it, e.g. Android in full screen); otherwise asks the
// player to turn their phone.
export function LandscapeGate({ active }: { active: boolean }) {
  const [portrait, setPortrait] = useState(false);
  useEffect(() => {
    if (!active) return;
    const mq = window.matchMedia("(orientation: portrait)");
    const update = () => setPortrait(mq.matches);
    update();
    mq.addEventListener("change", update);
    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    orientation?.lock?.("landscape").catch(() => {});
    return () => mq.removeEventListener("change", update);
  }, [active]);
  if (!active || !portrait) return null;
  return (
    <div className="fixed inset-0 z-[80] bg-black flex flex-col items-center justify-center gap-5 text-center p-8">
      <div className="text-7xl animate-[rotate-hint_2.5s_ease-in-out_infinite]">📱</div>
      <p className="text-2xl font-black text-amber-400">Turn your phone sideways</p>
      <p className="text-gray-400">The arena plays in landscape mode.</p>
      <button
        type="button"
        onClick={() => {
          const el = document.documentElement;
          void el.requestFullscreen?.().then(() => {
            const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
            return o?.lock?.("landscape");
          }).catch(() => {});
        }}
        className="px-5 py-2.5 rounded-full bg-amber-600 font-bold"
      >
        Go full screen
      </button>
    </div>
  );
}
