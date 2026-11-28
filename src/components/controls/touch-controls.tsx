"use client";

// On-screen controls in the style of mobile sports games: a floating
// joystick under the left thumb (hold it pushed to sprint), four round
// action buttons under the right thumb, and an inventory bar along the bottom.

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ItemId } from "@/lib/game";
import { Icon } from "@/components/icons";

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
          left: shown ? shown.x : 118,
          top: shown ? shown.y : "calc(100% - 118px)",
          opacity: shown ? 0.95 : 0.6,
        }}
      >
        {/* base */}
        <div
          className="relative rounded-full"
          style={{
            width: R * 2 + 28,
            height: R * 2 + 28,
            background: "radial-gradient(circle, rgba(255,255,255,0.04) 55%, rgba(255,255,255,0.14))",
            backdropFilter: "blur(4px)",
            border: `2.5px solid ${sprint ? "rgba(255,214,102,0.95)" : "rgba(255,255,255,0.7)"}`,
            boxShadow: sprint ? "0 0 22px rgba(255,214,102,0.45)" : "0 0 0 6px rgba(255,255,255,0.05), 0 6px 18px rgba(0,0,0,0.3)",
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
                  borderTop: "9px solid transparent",
                  borderBottom: "9px solid transparent",
                  borderLeft: `12px solid ${sprint ? "rgba(252,211,77,0.9)" : "rgba(255,255,255,0.75)"}`,
                }}
              />
            </div>
          )}
          {/* knob */}
          <div
            className="absolute left-1/2 top-1/2 rounded-full flex items-center justify-center"
            style={{
              width: 66,
              height: 66,
              transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))`,
              background: sprint
                ? "radial-gradient(circle at 40% 35%, #fff6d6, #ffd666 70%)"
                : "radial-gradient(circle at 40% 35%, #ffffff, #dfe3e8 70%)",
              boxShadow: "0 6px 16px rgba(0,0,0,0.45), inset 0 -3px 6px rgba(0,0,0,0.15)",
            }}
          >
            {sprint && <span className="text-[10px] font-black italic text-black/75 tracking-wider">SPRINT</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

// ----------------------------------------------------------- action pad

export type PadButtonSpec = {
  icon: ReactNode;
  label: string;
  onPress: (down: boolean) => void;
  tone?: "gold" | "red" | "blue" | "green";
  disabled?: boolean;
};

// Accent colours, kept muted so the buttons don't fight the picture.
const TONES = {
  gold: "#e7c27a",
  red: "#ec8f80",
  blue: "#97bfe6",
  green: "#a3cf9f",
} as const;

// Round sports-game buttons: a bright white rim on a smoky glass disc, a
// bold white icon and its name in italic capitals. The main action is the
// biggest and wears a coloured rim.
function RoundButton({ spec, size, main = false }: { spec: PadButtonSpec; size: number; main?: boolean }) {
  const [down, setDown] = useState(false);
  const accent = TONES[spec.tone ?? "gold"];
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
      className="relative rounded-full flex flex-col items-center justify-center select-none touch-none pointer-events-auto disabled:opacity-35 backdrop-blur-[3px] text-white"
      style={{
        width: size,
        height: size,
        transform: down ? "scale(0.92)" : "scale(1)",
        transition: "transform 60ms, background 60ms, box-shadow 60ms",
        background: down
          ? "radial-gradient(circle at 50% 40%, rgba(255,255,255,0.55), rgba(255,255,255,0.28))"
          : "radial-gradient(circle at 50% 35%, rgba(255,255,255,0.2), rgba(20,22,28,0.38) 75%)",
        border: `${main ? 3.5 : 2.5}px solid ${main ? accent : "rgba(255,255,255,0.88)"}`,
        boxShadow: down
          ? `0 0 24px ${main ? accent : "rgba(255,255,255,0.7)"}`
          : "inset 0 0 0 1.5px rgba(255,255,255,0.18), 0 6px 16px rgba(0,0,0,0.35)",
      }}
    >
      <span className="leading-none flex items-center justify-center drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" style={{ transform: main ? "scale(1.3)" : undefined }}>{spec.icon}</span>
      <span
        className="font-black italic uppercase leading-none tracking-wide mt-1"
        style={{ fontSize: Math.max(10, size * (main ? 0.14 : 0.16)), textShadow: "0 1px 3px rgba(0,0,0,0.75)" }}
      >
        {spec.label}
      </span>
    </button>
  );
}

// Laid out like a football game's buttons: the main action big in the
// corner, the others in an arc around it.
export function ActionPad({
  right, left, top, bottom,
}: { right: PadButtonSpec; left: PadButtonSpec; top: PadButtonSpec; bottom: PadButtonSpec }) {
  const main = 98;
  const small = 66;
  const arc = 122; // distance from the main button's centre
  const cx = 18 + main / 2; // main button centre, from the right and bottom edges
  const at = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    return { right: cx - Math.cos(a) * arc - small / 2, bottom: cx + Math.sin(a) * arc - small / 2 };
  };
  const spots = [
    { spec: left, pos: at(178) },
    { spec: bottom, pos: at(132) },
    { spec: top, pos: at(88) },
  ];
  return (
    <div className="absolute right-0 bottom-0 w-[260px] h-[260px] pointer-events-none">
      <div className="absolute" style={{ right: 18, bottom: 18 }}>
        <RoundButton spec={right} size={main} main />
      </div>
      {spots.map(({ spec, pos }) => (
        <div key={spec.label} className="absolute" style={{ right: pos.right, bottom: pos.bottom }}>
          <RoundButton spec={spec} size={small} />
        </div>
      ))}
    </div>
  );
}

// -------------------------------------------------------- inventory bar

export type InvSlot = {
  key: string;
  item: ItemId;
  name: string;
  note?: string; // small tag, e.g. "x2" or "worn"
  dim?: boolean; // can't be used right now
  burning?: boolean;
};

// A hotbar: numbered slots, the selected one lit, its name above. With
// `inline` it sits in the page flow instead of floating over the game.
export function InventoryBar({
  slots, selected, onSelect, capacity = 6, hint, inline = false,
}: {
  slots: InvSlot[];
  selected: string | null;
  onSelect: (key: string) => void;
  capacity?: number;
  hint?: string;
  inline?: boolean;
}) {
  const empty = Math.max(0, capacity - slots.length);
  const current = slots.find((s) => s.key === selected);
  return (
    <div
      className={`${inline ? "relative" : "absolute bottom-3 left-1/2 -translate-x-1/2"} flex flex-col items-center gap-1.5 pointer-events-none max-w-[calc(100%-1rem)]`}
    >
      <div className="text-[12px] font-medium bg-black/45 backdrop-blur-sm rounded-full px-3 py-0.5 whitespace-nowrap tracking-wide">
        {current ? (
          <>
            <span className="text-amber-200">{current.name}</span>
            {current.note ? <span className="text-white/55"> · {current.note}</span> : null}
          </>
        ) : (
          <span className="text-white/60">{hint ?? "Empty-handed"}</span>
        )}
      </div>
      <div className="flex gap-1 p-1 rounded-xl pointer-events-auto bg-black/40 backdrop-blur-md border border-white/10 shadow-[0_6px_20px_rgba(0,0,0,0.35)]">
        {slots.map((s, i) => {
          const on = s.key === selected;
          return (
            <button
              key={s.key}
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                onSelect(s.key);
              }}
              className={`relative w-12 h-12 rounded-lg flex items-center justify-center touch-none select-none transition-colors ${
                s.burning ? "animate-pulse" : ""
              } ${on ? "bg-white/15 text-amber-100" : "bg-white/[0.04] text-white/75 hover:bg-white/10"}`}
              style={{
                boxShadow: on
                  ? "inset 0 0 0 1.5px rgba(252,211,77,0.9), 0 0 14px rgba(252,211,77,0.25)"
                  : s.burning ? "inset 0 0 0 1.5px #f97316" : "inset 0 0 0 1px rgba(255,255,255,0.08)",
                opacity: s.dim ? 0.4 : 1,
              }}
              aria-label={s.name}
              aria-pressed={on}
              title={s.name}
            >
              <Icon name={s.item} size={26} />
              <span className="absolute top-0.5 left-1 text-[9px] font-semibold text-white/40 tabular-nums">{i + 1}</span>
              {s.burning && <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-orange-500 shadow-[0_0_8px_#f97316]" />}
              {s.note && (
                <span className="absolute bottom-0.5 right-1 text-[8px] font-bold uppercase text-amber-200/90">{s.note}</span>
              )}
            </button>
          );
        })}
        {Array.from({ length: empty }, (_, i) => (
          <div key={`e${i}`} className="w-12 h-12 rounded-lg bg-white/[0.02] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.05)]" />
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
