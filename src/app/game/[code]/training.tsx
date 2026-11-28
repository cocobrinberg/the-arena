"use client";

// The Training Center. You get a handful of training sessions; spend each
// one at a station and play it. How well you do sets your stats and which
// weapon you're trained in. Meanwhile the other tributes are training too:
// watch them, and walk over and talk to them.

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { beginArena, saveTraining } from "@/lib/server/actions";
import { createRng } from "@/lib/engine/rng";
import { hashString } from "@/lib/explore/world";
import { DISTRICTS, SKILLS, type Skill, type Tribute } from "@/lib/game";
import type { FighterSetup } from "@/lib/fight/sim";
import { Avatar, Button, Panel, districtColor, useAction } from "@/components/ui";
import { GRADE_TEXT, STATIONS, StationRunner, type Grade, type Station, type StationId, type StatKey } from "@/components/training/stations";
import { IncomingTalk, TalkPanel, useTalk } from "@/components/talk/talk";
import type { ReadyRoom } from "./room";

const FightArena = dynamic(() => import("@/components/fight/fight-arena"), { ssr: false });

const rand = () => Math.random();
const SESSIONS = 6;
const MAX_TOTAL = 12; // matches the server
const STAT_INFO: { key: StatKey; name: string; icon: string; text: string }[] = [
  { key: "strength", name: "Strength", icon: "💪", text: "Harder hits. Wading rapids, rockslides, holding off mutts." },
  { key: "speed", name: "Speed", icon: "⚡", text: "Faster movement and attacks. Winning races, climbing, escaping." },
  { key: "survival", name: "Survival", icon: "🌿", text: "Less damage, slower hunger, spotting poisoned food." },
];

type Result = { station: StationId; grade: Grade };
type Saved = { results: Result[]; skill: Skill | null };

const byStation = new Map(STATIONS.map((s) => [s.id, s]));

function derive(results: Result[]) {
  const stats: Record<StatKey, number> = { strength: 1, speed: 1, survival: 1 };
  const skills = new Map<Skill, Grade>();
  for (const r of results) {
    const st = byStation.get(r.station)!;
    if ("stat" in st.trains) {
      const total = stats.strength + stats.speed + stats.survival;
      stats[st.trains.stat] += Math.max(0, Math.min(r.grade, 5 - stats[st.trains.stat], MAX_TOTAL - total));
    } else {
      skills.set(st.trains.skill, Math.max(skills.get(st.trains.skill) ?? 0, r.grade) as Grade);
    }
  }
  return { stats, skills };
}

function bestSkill(skills: Map<Skill, Grade>): Skill {
  let best: Skill = "fists";
  let g = 0;
  for (const [s, grade] of skills) if (grade >= g && grade > 0) [best, g] = [s, grade];
  return best;
}

// The Gamemakers' private-session score, 1 to 12. Just for show.
function trainingScore(stats: Record<StatKey, number>, skillGrade: number) {
  const sum = stats.strength + stats.speed + stats.survival;
  return Math.max(1, Math.min(12, Math.round((sum - 3) * 0.85 + skillGrade * 1.6 + 1)));
}

function loadSaved(key: string): Saved {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const s = JSON.parse(raw) as Saved;
      if (Array.isArray(s.results)) return { results: s.results.filter((r) => byStation.has(r.station)).slice(0, SESSIONS), skill: s.skill ?? null };
    }
  } catch {}
  return { results: [], skill: null };
}

export default function Training({ room }: { room: ReadyRoom }) {
  const { game, tributes, userId, serverOffset } = room;
  const me = tributes.find((t) => t.user_id === userId);
  const isHost = game.host_id === userId;
  const storeKey = `arena:training:${me?.id ?? "none"}`;
  const [saved, setSaved] = useState<Saved>({ results: [], skill: null });
  const [loaded, setLoaded] = useState(false);
  const [active, setActive] = useState<Station | null>(null);
  const [sparring, setSparring] = useState<{ seed: number } | null>(null);
  const sparGrade = useRef<Grade | null>(null);
  const [talkTo, setTalkTo] = useState<string | null>(null);
  const talk = useTalk(game.id, me?.id ?? null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    queueMicrotask(() => {
      setSaved(loadSaved(storeKey));
      setLoaded(true);
    });
  }, [storeKey]);
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(storeKey, JSON.stringify(saved));
    } catch {}
  }, [saved, loaded, storeKey]);

  const { stats, skills } = useMemo(() => derive(saved.results), [saved.results]);
  const unlocked = SKILLS.filter((s) => (skills.get(s.id) ?? 0) > 0);
  const skill: Skill = saved.skill && (skills.get(saved.skill) ?? 0) > 0 ? saved.skill : bestSkill(skills);
  const left = SESSIONS - saved.results.length;
  const locked = !!me?.trained && loaded && saved.results.length > 0 && left >= 0 &&
    me.strength === stats.strength && me.speed === stats.speed && me.survival === stats.survival && me.skill === skill;
  const score = trainingScore(stats, skills.get(skill) ?? 0);
  const players = tributes.filter((t) => !t.is_bot);
  const ready = players.filter((t) => t.trained).length;

  const record = (station: StationId, grade: Grade) => {
    setSaved((s) => (s.results.length >= SESSIONS ? s : { ...s, results: [...s.results, { station, grade }] }));
  };

  const lockIn = () => run(() => saveTraining(game.id, { ...stats, skill }));

  const startStation = (s: Station) => {
    if (left <= 0 || locked) return;
    if (s.id === "sparring") {
      sparGrade.current = null;
      setSparring({ seed: Math.floor(rand() * 1e6) });
    } else setActive(s);
  };

  const mySetup: FighterSetup = {
    name: me?.name ?? "You", color: districtColor(me?.district ?? 1), hp: 100, weapon: "fists", skill: "fists", ...stats,
  };
  const dummy: FighterSetup = {
    name: "Training Dummy", color: "#a1a1aa", hp: 100, weapon: "fists", skill: "fists", strength: 2, speed: 3, survival: 3,
  };

  const floor = useTrainingFloor(game.id, tributes.filter((t) => t.is_bot && t.id !== me?.id), serverOffset);
  const talkPeer = talkTo ? tributes.find((t) => t.id === talkTo) ?? null : null;

  return (
    <main className="min-h-screen bg-black text-white px-4 py-6">
      <div className="max-w-5xl mx-auto flex flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-gray-500">Game {game.code}</p>
            <h1 className="text-3xl sm:text-4xl font-black tracking-wide text-amber-500">Training Center</h1>
          </div>
          {isHost && (
            <div className="flex items-center gap-3">
              <span className="text-sm text-gray-400">{ready}/{players.length} players ready</span>
              <Button disabled={busy} onClick={() => run(() => beginArena(game.id))}>
                Enter the Arena →
              </Button>
            </div>
          )}
        </header>
        {error && <p className="text-red-400 text-sm">{error}</p>}

        {me ? (
          <Panel className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-4">
              <Avatar t={me} size={56} />
              <div className="flex-1 min-w-48">
                <h2 className="text-2xl font-bold">{me.name}</h2>
                <p className="text-gray-400 text-sm">Tribute of District {me.district}. Make every session count.</p>
              </div>
              <div className="text-right">
                <div className="text-xs uppercase tracking-widest text-gray-500">Sessions left</div>
                <div className="flex gap-1.5 justify-end mt-1">
                  {Array.from({ length: SESSIONS }, (_, i) => {
                    const r = saved.results[i];
                    return (
                      <span
                        key={i}
                        title={r ? `${byStation.get(r.station)!.name}: ${GRADE_TEXT[r.grade]}` : "Unused"}
                        className={`w-6 h-6 rounded-full border-2 flex items-center justify-center text-[11px] ${
                          !r ? "border-zinc-600" : r.grade === 2 ? "bg-amber-500 border-amber-300" : r.grade === 1 ? "bg-emerald-600 border-emerald-400" : "bg-red-800 border-red-600"
                        }`}
                      >
                        {r ? byStation.get(r.station)!.icon : ""}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              {STAT_INFO.map((s) => (
                <div key={s.key} className="bg-black border border-zinc-800 rounded-xl p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{s.icon} {s.name}</span>
                    <span className="text-xl font-black">{stats[s.key]}</span>
                  </div>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <div key={n} className={`h-2 flex-1 rounded ${n <= stats[s.key] ? "bg-amber-500" : "bg-zinc-800"}`} />
                    ))}
                  </div>
                  <p className="text-xs text-gray-500">{s.text}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-2">
              <h3 className="font-semibold">Weapon skill</h3>
              {unlocked.length ? (
                <div className="flex flex-wrap gap-2">
                  {unlocked.map((s) => (
                    <button
                      key={s.id}
                      disabled={locked}
                      onClick={() => setSaved((x) => ({ ...x, skill: s.id }))}
                      className={`px-3 py-2 rounded-xl border-2 text-left text-sm ${skill === s.id ? "border-amber-500 bg-amber-950/30" : "border-zinc-800 hover:border-zinc-600"}`}
                    >
                      <b>{s.name}</b> <span className="text-gray-400">· {GRADE_TEXT[skills.get(s.id) ?? 0]}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500">None yet. Train at a weapon station (or spar) to earn one. Otherwise you fight as a Brawler.</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {locked ? (
                <span className="px-4 py-2 rounded-lg bg-emerald-900/50 border border-emerald-700 text-emerald-200 font-semibold">
                  Ready ✓ Training score: {score}
                </span>
              ) : (
                <Button disabled={busy || saved.results.length === 0} onClick={() => void lockIn()}>
                  {left > 0 ? `Finish early (${left} unused)` : "Lock in my training"}
                </Button>
              )}
              <span className="text-sm text-gray-400">
                {locked
                  ? "The Gamemakers have seen enough. Talk to the others while you wait."
                  : saved.results.length === 0
                    ? "Pick a station below to start. If you never train, you go in with 3 in every stat."
                    : `Gamemaker score so far: ${score} / 12`}
              </span>
            </div>
          </Panel>
        ) : (
          <Panel>
            <p className="text-gray-300">You&apos;re watching these Games as a spectator. The tributes are training…</p>
          </Panel>
        )}

        <section>
          <h2 className="text-xl font-semibold mb-3">Stations</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {STATIONS.map((s) => {
              const mine = saved.results.filter((r) => r.station === s.id);
              const here = floor.at.get(s.id) ?? [];
              return (
                <div key={s.id} className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-3xl">{s.icon}</span>
                    {mine.length > 0 && (
                      <span className="text-xs text-gray-400">best: {GRADE_TEXT[Math.max(...mine.map((r) => r.grade))]}</span>
                    )}
                  </div>
                  <div>
                    <div className="font-semibold leading-tight">{s.name}</div>
                    <div className="text-xs text-gray-500">{s.blurb}</div>
                  </div>
                  <div className="flex -space-x-2 min-h-7">
                    {here.slice(0, 5).map((t) => <Avatar key={t.id} t={t} size={26} />)}
                    {here.length > 5 && <span className="text-xs text-gray-500 pl-3 self-center">+{here.length - 5}</span>}
                  </div>
                  {me && (
                    <Button
                      variant="ghost"
                      disabled={left <= 0 || locked || !loaded}
                      onClick={() => startStation(s)}
                      className="text-sm py-1.5"
                    >
                      Train here
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <div className="grid md:grid-cols-[1fr_1.2fr] gap-6">
          <section>
            <h2 className="text-xl font-semibold mb-3">On the training floor</h2>
            <ul className="flex flex-col gap-2">
              {floor.feed.map((f) => (
                <li key={f.key} className="text-sm bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 flex items-center gap-2 animate-[fade-up_0.3s_ease-out]">
                  <Avatar t={f.t} size={24} />
                  <span className="text-gray-300">{f.text}</span>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">The Tributes</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2">
              {DISTRICTS.flatMap((d) => tributes.filter((t) => t.district === d)).map((t) => (
                <div key={t.id} className="flex items-center gap-2 bg-zinc-950 border border-zinc-800 rounded-lg p-2">
                  <Avatar t={t} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className={`text-sm truncate ${t.user_id === userId ? "text-amber-400 font-semibold" : ""}`}>
                      {t.name}{me?.ally_id === t.id ? " 🤝" : ""}
                    </div>
                    <div className="text-xs text-gray-500">{t.is_bot ? "🤖 bot" : t.trained ? "✓ ready" : "training…"}</div>
                  </div>
                  {me && t.id !== me.id && (
                    <button
                      onClick={() => setTalkTo(t.id)}
                      className="w-8 h-8 rounded-full bg-zinc-800 hover:bg-zinc-700 shrink-0"
                      aria-label={`Talk to ${t.name}`}
                      title={`Talk to ${t.name}`}
                    >
                      💬
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {active && (
        <StationRunner
          station={active}
          onCancel={() => setActive(null)}
          onFinish={(g) => {
            record(active.id, g);
            setActive(null);
          }}
        />
      )}

      {sparring && (
        <FightArena
          mode="practice"
          me={0}
          a={mySetup}
          b={dummy}
          seed={sparring.seed}
          backdrop="day"
          practiceLevel={0.45}
          onResult={(r) => {
            sparGrade.current = r.winner === 0 ? (r.hp[0] >= 60 ? 2 : 1) : 0;
          }}
          onClose={() => {
            if (sparGrade.current !== null) record("sparring", sparGrade.current);
            setSparring(null);
          }}
        />
      )}

      {me && talkPeer && (
        <TalkPanel
          gameId={game.id} me={me} peer={talkPeer} tributes={tributes} place="training" talk={talk}
          loneWolves={game.twist === "lone_wolves"} onClose={() => setTalkTo(null)}
        />
      )}
      {me && <IncomingTalk talk={talk} tributes={tributes} onOpen={setTalkTo} />}
    </main>
  );
}

// ------------------------------------------------- the simulated training floor

const SLOT_MS = 3500;
const SKILL_STATION: Record<Skill, StationId> = { spear: "spear", knives: "knives", bow: "bow", traps: "snares", fists: "sparring" };
const STAT_STATION: Record<StatKey, StationId> = { strength: "weights", speed: "course", survival: "plants" };

const LINES: Record<StationId, [string[], string[]]> = {
  weights: [["{n} strains under the bar and drops it.", "{n} can barely lift the lightest weights."], ["{n} lifts the heaviest bar on the rack.", "{n} tosses a sandbag clear across the gym."]],
  course: [["{n} trips on the rope net.", "{n} falls off the balance beam."], ["{n} flies through the obstacle course.", "{n} scales the climbing wall in seconds."]],
  plants: [["{n} reaches for the nightlock before the trainer stops them.", "{n} looks lost at the plants station."], ["{n} names every plant at the survival station.", "{n} builds a smokeless fire in under a minute."]],
  spear: [["{n}'s spear clatters off the dummy.", "{n} misses the target completely."], ["{n} hurls a spear dead center into a dummy.", "{n} pins a moving target to the wall."]],
  knives: [["{n} fumbles a throwing knife.", "{n}'s knife bounces off the board."], ["{n} sinks three knives into the target's heart.", "{n} flicks knives faster than you can see."]],
  bow: [["{n}'s arrow sails over the target.", "{n} snaps a bowstring."], ["{n} splits an arrow at forty paces.", "{n} hits every target in the archery range."]],
  snares: [["{n} tangles themselves in snare wire.", "{n}'s knot slips loose."], ["{n} rigs a snare that yanks a dummy into the air.", "{n} ties knots faster than the trainer."]],
  sparring: [["{n} gets thrown to the mat by the trainer.", "{n} takes a hard hit sparring."], ["{n} throws the sparring trainer to the mat.", "{n} wins three sparring rounds in a row."]],
};

function stationFor(t: Tribute, slot: number) {
  const rng = createRng(hashString(`floor:${t.id}:${Math.floor(slot / 4)}`));
  if (rng.chance(0.5)) return { station: SKILL_STATION[t.skill], good: rng.chance(0.75), rng };
  const stat = rng.pick<StatKey>(["strength", "speed", "survival"]);
  return { station: STAT_STATION[stat], good: rng.chance(t[stat] / 6), rng };
}

// Every viewer sees the same bots at the same stations at the same time.
function useTrainingFloor(gameId: string, bots: Tribute[], serverOffset: number) {
  const [slot, setSlot] = useState(() => Math.floor((Date.now() + serverOffset) / SLOT_MS));
  useEffect(() => {
    const id = setInterval(() => setSlot(Math.floor((Date.now() + serverOffset) / SLOT_MS)), 1000);
    return () => clearInterval(id);
  }, [serverOffset]);
  return useMemo(() => {
    const at = new Map<StationId, Tribute[]>();
    for (const t of bots) {
      const s = stationFor(t, slot).station;
      at.set(s, [...(at.get(s) ?? []), t]);
    }
    const feed: { key: string; t: Tribute; text: string }[] = [];
    if (bots.length) {
      for (let k = slot; k > slot - 6; k--) {
        const rng = createRng(hashString(`${gameId}:feed:${k}`));
        const t = rng.pick(bots);
        const s = stationFor(t, k);
        feed.push({ key: `${k}`, t, text: s.rng.pick(LINES[s.station][s.good ? 1 : 0]).replace("{n}", t.name) });
      }
    }
    return { at, feed };
  }, [gameId, bots, slot]);
}
