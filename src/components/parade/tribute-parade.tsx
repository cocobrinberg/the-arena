"use client";

// The opening ceremony before training: every district's tributes ride a
// chariot through the Capitol in costume, and the broadcast cuts from one
// district to the next. It's the same for everyone and just for show.

import { useEffect, useMemo, useRef, useState } from "react";
import type { Tribute } from "@/lib/game";
import { THEMES, featuredAt, planParade } from "@/lib/parade/parade";
import { Button, districtColor } from "@/components/ui";
import { ThreeCanvas } from "@/components/three-canvas";
import { Parade3D } from "./parade-3d";

const PREROLL = 2.5;

export default function TributeParade({ tributes, myDistrict, onDone, startAt = -PREROLL }: {
  tributes: Tribute[]; myDistrict: number | null; onDone: () => void; startAt?: number;
}) {
  const parade = useMemo(() => planParade(tributes), [tributes]);
  const mine = myDistrict === null ? -1 : parade.districts.indexOf(myDistrict);
  const [followMine, setFollowMine] = useState(false);
  const [t, setT] = useState(startAt);
  const startRef = useRef(0);
  useEffect(() => {
    let raf = 0;
    startRef.current = performance.now() - startAt * 1000;
    const tick = () => {
      setT(Math.min(parade.duration, (performance.now() - startRef.current) / 1000));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [parade, startAt]);

  const rt = Math.max(0, t);
  const inCircle = t >= parade.arrive - 1.5;
  const featured = followMine && mine >= 0 ? mine : featuredAt(parade, rt);
  const fd = parade.districts[featured];
  const following = followMine && mine >= 0 && !inCircle && t >= 0.5;
  const call = following ? { text: THEMES[parade.districts[mine]].call } : [...parade.calls].reverse().find((c) => c.t <= rt);
  const over = t >= parade.duration - 0.5;

  return (
    <main className="min-h-screen text-white px-4 py-6">
      <div className="max-w-6xl mx-auto flex flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-gray-500">Opening ceremony</p>
            <h1 className="text-3xl sm:text-4xl font-black text-gilded">The Tribute Parade</h1>
          </div>
          <div className="flex gap-2">
            {mine >= 0 && !inCircle && (
              <Button variant="ghost" onClick={() => setFollowMine(!followMine)}>
                {followMine ? "Broadcast camera" : "Follow my chariot"}
              </Button>
            )}
            <Button variant={over ? "primary" : "ghost"} onClick={onDone}>
              {over ? "On to training →" : "Skip"}
            </Button>
          </div>
        </header>

        <section className="relative rounded-2xl border border-zinc-800 bg-black overflow-hidden aspect-[16/9] max-h-[70vh] w-full">
          <ThreeCanvas make={(cv) => new Parade3D(cv, parade, tributes)} frame={(s) => s.render(t, followMine ? mine : -1)} />
          <div className="absolute left-3 top-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest">
            <span className="bg-red-600 text-white px-1.5 py-0.5 rounded animate-pulse">● Live</span>
            <span className="text-white/80 drop-shadow">{inCircle ? "The City Circle" : "The Capitol Avenue"}</span>
          </div>
          <ol className="hidden sm:block absolute right-3 top-3 w-48 bg-black/60 backdrop-blur rounded-xl p-2 text-xs space-y-0.5">
            <li className="px-1.5 pb-1 text-[10px] uppercase tracking-widest text-gray-400">Order of procession</li>
            {parade.districts.map((d, i) => (
              <li key={d} className={`flex items-center gap-2 px-1.5 py-0.5 rounded ${i === featured && !inCircle && t >= 0 ? "bg-white/15" : ""} ${i === mine ? "text-amber-300" : ""}`}>
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: districtColor(d) }} />
                <span className="w-6 tabular-nums text-gray-400">{d}</span>
                <span className="flex-1">{THEMES[d].name}</span>
              </li>
            ))}
          </ol>
          <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/90 to-transparent">
            {t >= 0.5 && !inCircle && fd !== undefined && (
              <div className="inline-flex items-center gap-2 mb-2 rounded-md bg-black/70 border-l-4 px-3 py-1" style={{ borderColor: districtColor(fd) }}>
                <span className="font-black">District {fd}</span>
                <span className="text-gray-300 text-sm">{THEMES[fd].name}</span>
                {featured === mine && <span className="text-amber-300 text-xs">· you</span>}
              </div>
            )}
            <p className="text-sm sm:text-base italic text-gray-100">
              {t < 0 ? "The doors of the Remake Center swing open, and the crowd begins to roar…" : call?.text}
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
