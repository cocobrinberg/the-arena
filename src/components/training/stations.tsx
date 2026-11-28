"use client";

// The training center's stations. Each one is a short game; how well you
// do (0 = poor, 1 = good, 2 = excellent) decides what you take into the
// arena. Weights, the obstacle course and the plants station build your
// stats; the weapon stations decide which weapon you're trained in.

import { useCallback, useEffect, useRef, useState } from "react";
import type { Skill } from "@/lib/game";
import { sfx } from "@/lib/sfx";
import { Button } from "@/components/ui";

export type Grade = 0 | 1 | 2;
export type StatKey = "strength" | "speed" | "survival";
export type StationId = "weights" | "course" | "plants" | "spear" | "knives" | "bow" | "snares" | "sparring";

export type Station = {
  id: StationId;
  name: string;
  icon: string;
  trains: { stat: StatKey } | { skill: Skill };
  blurb: string;
  how: string;
};

export const STATIONS: Station[] = [
  { id: "weights", name: "Weights", icon: "🏋️", trains: { stat: "strength" }, blurb: "Builds Strength", how: "Mash Space (or tap LIFT) as fast as you can to get the bar over the line before time runs out." },
  { id: "course", name: "Obstacle course", icon: "🏃", trains: { stat: "speed" }, blurb: "Builds Speed", how: "Each obstacle shows an arrow. Press that arrow (or WASD, or tap it) before it's too late. It gets faster." },
  { id: "plants", name: "Edible plants", icon: "🌿", trains: { stat: "survival" }, blurb: "Builds Survival", how: "Read each plant and decide: eat it or leave it. Nightlock and its friends will kill you in the arena." },
  { id: "spear", name: "Spears", icon: "🔱", trains: { skill: "spear" }, blurb: "Spear skill", how: "Click or tap the targets as they slide past. Big targets, but they move." },
  { id: "knives", name: "Throwing knives", icon: "🔪", trains: { skill: "knives" }, blurb: "Knife skill", how: "Click or tap the targets before they vanish. Small and quick." },
  { id: "bow", name: "Archery", icon: "🏹", trains: { skill: "bow" }, blurb: "Bow skill", how: "Click or tap the far targets. They drift in the wind." },
  { id: "snares", name: "Snares & knots", icon: "🪢", trains: { skill: "traps" }, blurb: "Trapper skill", how: "Watch the knot sequence, then repeat it. Each round adds a step." },
  { id: "sparring", name: "Sparring", icon: "🥊", trains: { skill: "fists" }, blurb: "Brawler skill", how: "Fight the training dummy hand to hand. Win to earn the Brawler skill." },
];

// Randomness for the station games (kept out of render).
const rand = () => Math.random();

export const GRADE_TEXT = ["Poor", "Good", "Excellent"] as const;

type GameProps = { onDone: (grade: Grade, note: string) => void };

// ------------------------------------------------------------------- shell

export function StationRunner({ station, onFinish, onCancel }: {
  station: Station; onFinish: (grade: Grade) => void; onCancel: () => void;
}) {
  const [stage, setStage] = useState<"intro" | "play" | "done">("intro");
  const [result, setResult] = useState<{ grade: Grade; note: string } | null>(null);
  const done = useCallback((grade: Grade, note: string) => {
    setResult({ grade, note });
    setStage("done");
    if (grade === 2) sfx.chime();
  }, []);

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-3 select-none">
      <div className="w-full max-w-2xl bg-zinc-950 border-2 border-zinc-700 rounded-2xl p-5 flex flex-col gap-4 animate-[pop_0.3s_ease-out]">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-2xl font-black">{station.icon} {station.name}</h2>
          {stage !== "done" && (
            <button onClick={onCancel} className="text-sm text-gray-400 hover:text-white">Leave station</button>
          )}
        </div>
        {stage === "intro" && (
          <div className="flex flex-col gap-4 items-start">
            <p className="text-gray-300">{station.how}</p>
            <p className="text-xs text-gray-500">This uses one of your training sessions once you finish it.</p>
            <Button onClick={() => setStage("play")} className="text-lg px-8">Start</Button>
          </div>
        )}
        {stage === "play" && <Game id={station.id} onDone={done} />}
        {stage === "done" && result && (
          <div className="flex flex-col items-center gap-3 text-center py-4">
            <p className={`text-4xl font-black ${result.grade === 2 ? "text-amber-400" : result.grade === 1 ? "text-emerald-400" : "text-red-400"}`}>
              {GRADE_TEXT[result.grade]}
            </p>
            <p className="text-gray-300">{result.note}</p>
            <p className="text-sm text-gray-500">
              {"stat" in station.trains
                ? result.grade ? `+${result.grade} ${station.trains.stat}` : "No improvement this time."
                : result.grade ? `You can now take ${station.name.toLowerCase()} as your skill.` : "Not good enough to call it your skill yet."}
            </p>
            <Button onClick={() => onFinish(result.grade)}>Back to the training floor</Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Game({ id, onDone }: { id: StationId } & GameProps) {
  if (id === "weights") return <Weights onDone={onDone} />;
  if (id === "course") return <Course onDone={onDone} />;
  if (id === "plants") return <Plants onDone={onDone} />;
  if (id === "snares") return <Snares onDone={onDone} />;
  if (id === "spear") return <Targets onDone={onDone} count={12} life={1700} size={70} move={0.9} drift={0} />;
  if (id === "knives") return <Targets onDone={onDone} count={18} life={900} size={42} move={0} drift={0} />;
  if (id === "bow") return <Targets onDone={onDone} count={14} life={1400} size={34} move={0} drift={0.6} />;
  return null; // sparring runs the real fight, see training.tsx
}

function useNow(active = true) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const loop = () => {
      setNow(performance.now());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active]);
  return now;
}

// ----------------------------------------------------------------- weights

const LIFT_TIME = 8000;
const LIFT_GOOD = 34;
const LIFT_GREAT = 52;

function Weights({ onDone }: GameProps) {
  const [start] = useState(() => performance.now());
  const [reps, setReps] = useState(0);
  const now = useNow();
  const left = Math.max(0, LIFT_TIME - (now - start));
  const ended = useRef(false);
  const lift = useCallback(() => {
    if (ended.current) return;
    setReps((r) => r + 1);
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === "Space" || e.code === "KeyJ" || e.code === "Enter") {
        e.preventDefault();
        lift();
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [lift]);

  useEffect(() => {
    if (left > 0 || ended.current) return;
    ended.current = true;
    const grade: Grade = reps >= LIFT_GREAT ? 2 : reps >= LIFT_GOOD ? 1 : 0;
    onDone(grade, `${reps} lifts in ${LIFT_TIME / 1000} seconds.`);
  }, [left, reps, onDone]);

  const h = Math.min(1, reps / LIFT_GREAT);
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="text-sm text-gray-400 tabular-nums">{(left / 1000).toFixed(1)}s · {reps} lifts</div>
      <div className="relative w-40 h-64 bg-zinc-900 rounded-xl border border-zinc-700 overflow-hidden">
        <div className="absolute inset-x-0 border-t-2 border-dashed border-emerald-500" style={{ bottom: `${(LIFT_GOOD / LIFT_GREAT) * 100}%` }} />
        <div className="absolute inset-x-0 border-t-2 border-dashed border-amber-400" style={{ bottom: "97%" }} />
        <div className="absolute left-2 right-2 h-5 rounded bg-zinc-300 transition-[bottom] duration-100" style={{ bottom: `calc(${h * 92}% + 4px)` }}>
          <div className="absolute -left-1 -top-2 w-4 h-9 rounded bg-zinc-600" />
          <div className="absolute -right-1 -top-2 w-4 h-9 rounded bg-zinc-600" />
        </div>
      </div>
      <button
        onPointerDown={(e) => {
          e.preventDefault();
          lift();
        }}
        className="w-40 h-20 rounded-2xl bg-amber-600 active:bg-amber-500 text-2xl font-black touch-none"
      >
        LIFT
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ course

const DIRS = ["up", "down", "left", "right"] as const;
type Dir = (typeof DIRS)[number];
const ARROW: Record<Dir, string> = { up: "⬆️", down: "⬇️", left: "⬅️", right: "➡️" };
const KEY_DIR: Record<string, Dir> = {
  ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
};
const OBSTACLES = 14;

function Course({ onDone }: GameProps) {
  const [seq] = useState(() => Array.from({ length: OBSTACLES }, () => DIRS[Math.floor(rand() * 4)]));
  const [i, setI] = useState(0);
  const [shownAt, setShownAt] = useState(() => performance.now() + 600);
  const [hits, setHits] = useState(0);
  const [flash, setFlash] = useState<"hit" | "miss" | null>(null);
  const now = useNow();
  const windowMs = 1300 - (i / OBSTACLES) * 650;
  const ended = useRef(false);

  const next = useCallback((hit: boolean) => {
    if (ended.current) return;
    if (hit) sfx.block();
    else sfx.hit(false);
    setFlash(hit ? "hit" : "miss");
    const h = hits + (hit ? 1 : 0);
    setHits(h);
    if (i + 1 >= OBSTACLES) {
      ended.current = true;
      const grade: Grade = h >= 12 ? 2 : h >= 8 ? 1 : 0;
      setTimeout(() => onDone(grade, `Cleared ${h} of ${OBSTACLES} obstacles.`), 300);
      return;
    }
    setI(i + 1);
    setShownAt(performance.now() + 250);
  }, [hits, i, onDone]);

  const press = useCallback((d: Dir) => {
    if (performance.now() < shownAt) return;
    next(d === seq[i]);
  }, [next, seq, i, shownAt]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const d = KEY_DIR[e.code];
      if (!d || e.repeat) return;
      e.preventDefault();
      press(d);
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [press]);

  useEffect(() => {
    if (!ended.current && now > shownAt + windowMs) queueMicrotask(() => next(false));
  }, [now, shownAt, windowMs, next]);

  const visible = now >= shownAt;
  const frac = visible ? Math.max(0, 1 - (now - shownAt) / windowMs) : 1;
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="w-full h-3 bg-zinc-800 rounded-full overflow-hidden">
        <div className="h-full bg-sky-500 transition-[width]" style={{ width: `${(i / OBSTACLES) * 100}%` }} />
      </div>
      <div className="text-sm text-gray-400">Obstacle {i + 1} / {OBSTACLES} · {hits} cleared</div>
      <div
        className={`w-40 h-40 rounded-3xl flex items-center justify-center text-7xl border-4 transition-colors ${
          flash === "hit" ? "border-emerald-500" : flash === "miss" ? "border-red-500" : "border-zinc-700"
        }`}
      >
        {visible ? ARROW[seq[i]] : "…"}
      </div>
      <div className="w-40 h-2 bg-zinc-800 rounded-full overflow-hidden">
        <div className="h-full bg-amber-500" style={{ width: `${frac * 100}%` }} />
      </div>
      <div className="grid grid-cols-3 gap-2 w-48">
        <span />
        <PadBtn d="up" onPress={press} />
        <span />
        <PadBtn d="left" onPress={press} />
        <PadBtn d="down" onPress={press} />
        <PadBtn d="right" onPress={press} />
      </div>
    </div>
  );
}

function PadBtn({ d, onPress }: { d: Dir; onPress: (d: Dir) => void }) {
  return (
    <button
      onPointerDown={(e) => {
        e.preventDefault();
        onPress(d);
      }}
      className="h-14 rounded-xl bg-zinc-800 active:bg-zinc-600 text-2xl touch-none"
      aria-label={d}
    >
      {ARROW[d]}
    </button>
  );
}

// ------------------------------------------------------------------ plants

const PLANTS: { name: string; emoji: string; clue: string; safe: boolean; why: string }[] = [
  { name: "Katniss root", emoji: "🥔", clue: "Arrowhead-shaped leaves at the water's edge. A starchy, bluish tuber.", safe: true, why: "Katniss roots are filling and safe." },
  { name: "Wild onion", emoji: "🧅", clue: "Thin hollow leaves. Crush one and it smells strongly of onion.", safe: true, why: "If it smells like onion, it's onion." },
  { name: "Cattail", emoji: "🌾", clue: "Tall reeds in the marsh with a brown, sausage-shaped head.", safe: true, why: "Cattail roots and shoots are edible." },
  { name: "Pine bark", emoji: "🌲", clue: "The soft, pale inner layer under the bark of a pine tree.", safe: true, why: "Inner pine bark can keep you alive." },
  { name: "Dandelion", emoji: "🌼", clue: "Jagged leaves, a yellow flower, milky sap in the stem.", safe: true, why: "Every part of a dandelion is edible." },
  { name: "Blackberries", emoji: "🫐", clue: "Clusters of many tiny bubbles on a thorny bramble.", safe: true, why: "Clustered blackberries are safe." },
  { name: "Wild mint", emoji: "🌿", clue: "Square stem, toothed leaves, a fresh cool smell.", safe: true, why: "Mint is safe and settles the stomach." },
  { name: "Nightlock", emoji: "⚫", clue: "Small, round, glossy berries, so dark purple they look black.", safe: false, why: "Nightlock kills in under a minute." },
  { name: "White berries", emoji: "⚪", clue: "Waxy white berries growing in bunches on a vine.", safe: false, why: "White berries are almost always poisonous." },
  { name: "Ringed mushroom", emoji: "🍄", clue: "Pale cap, white gills, a ring on the stem and a cup at the base.", safe: false, why: "That's a death cap." },
  { name: "Hemlock", emoji: "🌱", clue: "Lacy white flowers, a purple-spotted stem and a musty smell.", safe: false, why: "Hemlock is deadly." },
  { name: "Foxglove", emoji: "🌸", clue: "Tall spikes of drooping purple bell-shaped flowers.", safe: false, why: "Foxglove stops your heart." },
  { name: "Three-leaf vine", emoji: "☘️", clue: "Shiny leaves in groups of three, climbing a tree trunk.", safe: false, why: "Leaves of three, let it be." },
  { name: "Bitter almond pits", emoji: "🌰", clue: "Pits from a wild fruit that smell sharply of almonds.", safe: false, why: "That almond smell is cyanide." },
];
const PLANT_ROUNDS = 8;
const PLANT_TIME = 7000;

function Plants({ onDone }: GameProps) {
  const [deck] = useState(() => [...PLANTS].sort(() => rand() - 0.5).slice(0, PLANT_ROUNDS));
  const [i, setI] = useState(0);
  const [right, setRight] = useState(0);
  const [shownAt, setShownAt] = useState(() => performance.now());
  const [feedback, setFeedback] = useState<{ ok: boolean; why: string } | null>(null);
  const now = useNow(!feedback);
  const ended = useRef(false);

  const answer = useCallback((eat: boolean | null) => {
    if (feedback || ended.current) return;
    const p = deck[i];
    const ok = eat === p.safe;
    if (ok) sfx.chime();
    else sfx.hit(false);
    setRight((r) => r + (ok ? 1 : 0));
    setFeedback({ ok, why: eat === null ? `Too slow! ${p.why}` : p.why });
  }, [deck, i, feedback]);

  useEffect(() => {
    if (!feedback && now - shownAt > PLANT_TIME) queueMicrotask(() => answer(null));
  }, [now, shownAt, feedback, answer]);

  const advance = () => {
    if (i + 1 >= PLANT_ROUNDS) {
      ended.current = true;
      const grade: Grade = right >= 7 ? 2 : right >= 5 ? 1 : 0;
      onDone(grade, `You got ${right} of ${PLANT_ROUNDS} right.`);
      return;
    }
    setFeedback(null);
    setI(i + 1);
    setShownAt(performance.now());
  };

  const p = deck[i];
  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <div className="text-sm text-gray-400">Plant {i + 1} / {PLANT_ROUNDS} · {right} right</div>
      <div className="text-7xl">{p.emoji}</div>
      <div>
        <p className="text-xl font-bold">{p.name}</p>
        <p className="text-gray-300 max-w-md">{p.clue}</p>
      </div>
      {feedback ? (
        <div className="flex flex-col items-center gap-3">
          <p className={`font-bold ${feedback.ok ? "text-emerald-400" : "text-red-400"}`}>{feedback.ok ? "Right!" : "Wrong!"} {feedback.why}</p>
          <Button onClick={advance}>{i + 1 >= PLANT_ROUNDS ? "Finish" : "Next plant"}</Button>
        </div>
      ) : (
        <>
          <div className="w-48 h-2 bg-zinc-800 rounded-full overflow-hidden">
            <div className="h-full bg-amber-500" style={{ width: `${Math.max(0, 1 - (now - shownAt) / PLANT_TIME) * 100}%` }} />
          </div>
          <div className="flex gap-3">
            <Button onClick={() => answer(true)} className="bg-emerald-700 hover:bg-emerald-600 border-emerald-500">😋 Eat it</Button>
            <Button variant="danger" onClick={() => answer(false)}>🚫 Leave it</Button>
          </div>
        </>
      )}
    </div>
  );
}

// ----------------------------------------------------------------- targets

type Target = { id: number; x: number; y: number; at: number; dir: number; hit: boolean };

function Targets({ onDone, count, life, size, move, drift }: GameProps & {
  count: number; life: number; size: number; move: number; drift: number;
}) {
  const [targets, setTargets] = useState<Target[]>([]);
  const spawned = useRef(0);
  const [hits, setHits] = useState(0);
  const now = useNow();
  const [start] = useState(() => performance.now() + 500);
  const gap = life * 0.75;
  const ended = useRef(false);

  useEffect(() => {
    const due = Math.floor((now - start) / gap) + 1;
    if (now < start || spawned.current >= count || spawned.current >= due) return;
    const n = spawned.current++;
    queueMicrotask(() => setTargets((t) => [...t, {
      id: n, x: 10 + rand() * 80, y: 15 + rand() * 65, at: performance.now(), dir: rand() < 0.5 ? -1 : 1, hit: false,
    }]));
  }, [now, start, gap, count]);

  useEffect(() => {
    if (ended.current || spawned.current < count) return;
    const last = targets[targets.length - 1];
    if (!last || now - last.at < life) return;
    ended.current = true;
    const ratio = hits / count;
    const grade: Grade = ratio >= 0.8 ? 2 : ratio >= 0.5 ? 1 : 0;
    queueMicrotask(() => onDone(grade, `You hit ${hits} of ${count} targets.`));
  }, [now, targets, hits, count, life, onDone]);

  const pos = (t: Target) => {
    const age = (now - t.at) / life;
    let x = t.x + t.dir * move * age * 30;
    const y = t.y + Math.sin(age * Math.PI * 2) * drift * 8;
    x += drift * age * 12;
    return { x: Math.max(4, Math.min(96, x)), y };
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="text-sm text-gray-400 text-center">{hits} hits · {Math.max(0, count - targets.length)} targets left</div>
      <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-gradient-to-b from-sky-900 to-emerald-950 border border-zinc-700 cursor-crosshair touch-none">
        {targets.map((t) => {
          const age = now - t.at;
          if (t.hit || age > life) return null;
          const p = pos(t);
          return (
            <button
              key={t.id}
              onPointerDown={(e) => {
                e.preventDefault();
                sfx.hit(true);
                setHits((h) => h + 1);
                setTargets((ts) => ts.map((x) => (x.id === t.id ? { ...x, hit: true } : x)));
              }}
              className="absolute rounded-full -translate-x-1/2 -translate-y-1/2 border-4 border-white bg-red-600 flex items-center justify-center"
              style={{ left: `${p.x}%`, top: `${p.y}%`, width: size, height: size, opacity: Math.min(1, (life - age) / 250) }}
              aria-label="Target"
            >
              <span className="block rounded-full bg-white" style={{ width: size * 0.45, height: size * 0.45 }}>
                <span className="block rounded-full bg-red-600 m-auto mt-[25%]" style={{ width: size * 0.2, height: size * 0.2 }} />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ snares

const KNOTS = [
  { c: "bg-red-600", label: "Overhand" },
  { c: "bg-sky-600", label: "Loop" },
  { c: "bg-emerald-600", label: "Hitch" },
  { c: "bg-amber-500", label: "Noose" },
];

function Snares({ onDone }: GameProps) {
  const [seq, setSeq] = useState<number[]>(() => Array.from({ length: 3 }, () => Math.floor(rand() * 4)));
  const [showing, setShowing] = useState(true);
  const [lit, setLit] = useState<number | null>(null);
  const [input, setInput] = useState<number[]>([]);
  const [rounds, setRounds] = useState(0);
  const ended = useRef(false);

  useEffect(() => {
    if (!showing) return;
    let k = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    seq.forEach((n, i) => {
      timers.push(setTimeout(() => {
        setLit(n);
        sfx.block();
      }, 600 + i * 650));
      timers.push(setTimeout(() => setLit(null), 600 + i * 650 + 420));
      k = i;
    });
    timers.push(setTimeout(() => setShowing(false), 600 + k * 650 + 600));
    return () => timers.forEach(clearTimeout);
  }, [seq, showing]);

  const finish = (passed: number) => {
    ended.current = true;
    const grade: Grade = passed >= 4 ? 2 : passed >= 2 ? 1 : 0;
    onDone(grade, `You tied ${passed} snare${passed === 1 ? "" : "s"} correctly.`);
  };

  const tap = (n: number) => {
    if (showing || ended.current) return;
    setLit(n);
    setTimeout(() => setLit(null), 180);
    const next = [...input, n];
    if (seq[next.length - 1] !== n) {
      sfx.hit(false);
      finish(rounds);
      return;
    }
    sfx.block();
    if (next.length < seq.length) {
      setInput(next);
      return;
    }
    const passed = rounds + 1;
    setRounds(passed);
    if (passed >= 5) {
      finish(passed);
      return;
    }
    setInput([]);
    setSeq([...seq, Math.floor(rand() * 4)]);
    setShowing(true);
  };

  return (
    <div className="flex flex-col items-center gap-4">
      <p className="text-sm text-gray-400">
        Snare {rounds + 1} · {seq.length} steps · {showing ? "Watch closely…" : `Your turn (${input.length}/${seq.length})`}
      </p>
      <div className="grid grid-cols-2 gap-3">
        {KNOTS.map((k, i) => (
          <button
            key={k.label}
            onPointerDown={(e) => {
              e.preventDefault();
              tap(i);
            }}
            className={`w-32 h-24 rounded-2xl font-bold text-white transition ${k.c} ${lit === i ? "brightness-150 scale-105 ring-4 ring-white" : "brightness-75"} touch-none`}
          >
            🪢 {k.label}
          </button>
        ))}
      </div>
    </div>
  );
}
