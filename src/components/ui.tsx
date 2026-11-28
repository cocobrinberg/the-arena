"use client";

import { useState } from "react";
import { DISTRICT_COLORS, type Tribute } from "@/lib/game";
import type { ActionResult } from "@/lib/server/actions";

export function districtColor(d: number) {
  return DISTRICT_COLORS[(d - 1) % DISTRICT_COLORS.length];
}

export function Avatar({ t, size = 40, dim }: { t: Pick<Tribute, "name" | "district">; size?: number; dim?: boolean }) {
  return (
    <div
      className="rounded-full flex items-center justify-center font-black text-black shrink-0 relative"
      style={{
        width: size, height: size, fontSize: size * 0.42,
        background: districtColor(t.district), opacity: dim ? 0.35 : 1, filter: dim ? "grayscale(1)" : undefined,
      }}
      title={`${t.name}, District ${t.district}`}
    >
      {t.name.slice(0, 1).toUpperCase()}
      <span
        className="absolute -bottom-1 -right-1 bg-black text-white rounded-full border border-zinc-700 flex items-center justify-center"
        style={{ width: size * 0.45, height: size * 0.45, fontSize: size * 0.24 }}
      >
        {t.district}
      </span>
    </div>
  );
}

export function Bar({ value, max = 100, color, label }: { value: number; max?: number; color: string; label?: string }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="w-full">
      {label && (
        <div className="flex justify-between text-xs text-gray-400 mb-0.5">
          <span>{label}</span>
          <span>{Math.round(value)}</span>
        </div>
      )}
      <div className="h-2.5 bg-black/60 ring-1 ring-white/5 rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-700"
          style={{ width: `${pct}%`, background: `linear-gradient(180deg, ${color}, color-mix(in srgb, ${color} 65%, black))`, boxShadow: `0 0 10px ${color}55` }}
        />
      </div>
    </div>
  );
}

export function healthColor(hp: number) {
  return hp > 60 ? "#22c55e" : hp > 30 ? "#eab308" : "#ef4444";
}

export function Panel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <section
      className={`relative rounded-2xl border border-white/[0.07] bg-gradient-to-b from-zinc-900/80 to-zinc-950/80 p-4 sm:p-5 shadow-[0_1px_0_0_rgba(255,255,255,0.04)_inset,0_20px_40px_-20px_rgba(0,0,0,0.8)] backdrop-blur-sm ${className}`}
    >
      {children}
    </section>
  );
}

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" };

export function Button({ variant = "primary", className = "", ...rest }: ButtonProps) {
  const styles = {
    primary:
      "bg-gradient-to-b from-amber-400 to-amber-600 text-amber-950 shadow-[0_1px_0_0_rgba(255,255,255,0.35)_inset,0_8px_24px_-8px_rgba(245,158,11,0.6)] enabled:hover:from-amber-300 enabled:hover:to-amber-500",
    ghost: "border border-white/10 bg-white/[0.03] text-gray-200 enabled:hover:border-amber-500/60 enabled:hover:bg-amber-500/10",
    danger: "border border-red-900/80 text-red-300 enabled:hover:bg-red-950/50 enabled:hover:border-red-700",
  }[variant];
  return (
    <button
      {...rest}
      className={`px-5 py-2.5 rounded-xl font-semibold tracking-wide transition enabled:active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed ${styles} ${className}`}
    />
  );
}

// Run a server action with a busy flag and an error message.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(action: () => Promise<ActionResult>) {
    setBusy(true);
    setError(null);
    try {
      const res = await action();
      if (!res.ok) setError(res.error);
      return res.ok;
    } catch {
      setError("Couldn't reach the game server. Check your connection.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run, setError };
}
