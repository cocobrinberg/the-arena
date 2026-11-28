"use client";

// The tribute parade, run as a chariot race before training begins. It's
// simulated from the game id, so everyone sees the same race; it's for show
// and doesn't change anyone's stats.

import { useEffect, useMemo, useRef, useState } from "react";
import type { Tribute } from "@/lib/game";
import { FINISH_S, START_S, raceAt, simulateRace } from "@/lib/parade/race";
import { Button, districtColor } from "@/components/ui";
import { ThreeCanvas } from "@/components/three-canvas";
import { Race3D } from "./race-3d";

export default function ChariotRace({ seed, tributes, myDistrict, onDone }: {
  seed: string; tributes: Tribute[]; myDistrict: number | null; onDone: () => void;
}) {
  const race = useMemo(() => simulateRace(seed, tributes), [seed, tributes]);
  const mine = myDistrict === null ? -1 : race.districts.indexOf(myDistrict);
  const [follow, setFollow] = useState<"leader" | "mine">(mine >= 0 ? "mine" : "leader");
  const [t, setT] = useState(-3);
  const startRef = useRef(0);
  useEffect(() => {
    let raf = 0;
    startRef.current = performance.now() + 3000;
    const tick = () => {
      setT(Math.min(race.duration, (performance.now() - startRef.current) / 1000));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [race]);

  const rt = Math.max(0, t);
  const pos = raceAt(race, rt);
  const standing = race.districts
    .map((d, i) => ({ d, i, s: pos[i].s, done: race.finish[i] <= rt }))
    .sort((a, b) => (a.done && b.done ? race.finish[a.i] - race.finish[b.i] : b.s - a.s));
  const leader = standing[0].i;
  const followIdx = follow === "mine" && mine >= 0 ? mine : leader;
  const call = [...race.calls].reverse().find((c) => c.t <= rt);
  const over = rt >= race.finish[race.order[0]] + 4;
  const pct = Math.min(100, Math.max(0, ((pos[leader].s - START_S) / (FINISH_S - START_S)) * 100));

  return (
    <main className="min-h-screen text-white px-4 py-6">
      <div className="max-w-6xl mx-auto flex flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-gray-500">Opening ceremony</p>
            <h1 className="text-3xl sm:text-4xl font-black text-gilded">The Chariot Race</h1>
          </div>
          <div className="flex gap-2">
            {mine >= 0 && (
              <Button variant="ghost" onClick={() => setFollow(follow === "mine" ? "leader" : "mine")}>
                {follow === "mine" ? "Follow the leader" : "Follow my chariot"}
              </Button>
            )}
            <Button variant={over ? "primary" : "ghost"} onClick={onDone}>
              {over ? "On to training →" : "Skip"}
            </Button>
          </div>
        </header>

        <section className="relative rounded-2xl border border-zinc-800 bg-black overflow-hidden aspect-[16/9] max-h-[70vh] w-full">
          <ThreeCanvas make={(cv) => new Race3D(cv, race, tributes)} frame={(s) => s.render(rt, followIdx)} />
          <div className="absolute left-3 top-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest">
            <span className="bg-red-600 text-white px-1.5 py-0.5 rounded animate-pulse">● Live</span>
            <span className="text-white/80 drop-shadow">The City Circle</span>
          </div>
          {t < 0 && (
            <div className="absolute inset-0 flex items-center justify-center">
              <p className="text-7xl font-black text-gilded drop-shadow-lg">{Math.ceil(-t)}</p>
            </div>
          )}
          <ol className="absolute right-3 top-3 w-44 sm:w-52 bg-black/65 backdrop-blur rounded-xl p-2 text-xs sm:text-sm space-y-0.5">
            {standing.map((row, place) => (
              <li key={row.d} className={`flex items-center gap-2 px-1.5 py-0.5 rounded ${row.i === mine ? "bg-amber-500/20" : ""}`}>
                <span className="w-4 text-gray-400 tabular-nums">{place + 1}</span>
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: districtColor(row.d) }} />
                <span className="flex-1">District {row.d}</span>
                {row.done && <span>🏁</span>}
              </li>
            ))}
          </ol>
          <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/90 to-transparent">
            <div className="h-1.5 bg-white/15 rounded-full overflow-hidden mb-2 max-w-md">
              <div className="h-full bg-amber-500" style={{ width: `${pct}%` }} />
            </div>
            <p className="text-sm sm:text-base italic text-gray-100">{t < 0 ? "The chariots line up beneath the Capitol stands…" : call?.text}</p>
          </div>
        </section>

        {over && (
          <section className="rounded-2xl border border-amber-700/40 bg-zinc-950 p-4">
            <p className="font-bold mb-2">Results</p>
            <div className="flex flex-wrap gap-2">
              {race.order.map((i, place) => (
                <span key={i} className="text-sm rounded-lg border border-zinc-800 px-2 py-1" style={{ color: districtColor(race.districts[i]) }}>
                  {place === 0 ? "🥇" : place === 1 ? "🥈" : place === 2 ? "🥉" : `${place + 1}.`} District {race.districts[i]}
                </span>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
