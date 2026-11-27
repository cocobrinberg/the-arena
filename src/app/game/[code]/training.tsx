"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { beginArena, saveTraining } from "@/lib/server/actions";
import { DISTRICTS, SKILLS, type Skill, type WeaponId } from "@/lib/game";
import type { FighterSetup } from "@/lib/fight/sim";
import { Avatar, Button, Panel, districtColor, useAction } from "@/components/ui";
import type { ReadyRoom } from "./room";

const FightArena = dynamic(() => import("@/components/fight/fight-arena"), { ssr: false });

const STATS = [
  { key: "strength", name: "Strength", icon: "💪", text: "Harder hits in fights. Helps with strength checks: wading rapids, rockslides, holding off mutts." },
  { key: "speed", name: "Speed", icon: "⚡", text: "Faster movement and attacks. Helps you win races to supplies, climb, and escape." },
  { key: "survival", name: "Survival", icon: "🌿", text: "Take less damage, recover stamina faster, get hungry slower. Helps with foraging and enduring disasters." },
] as const;

type StatKey = (typeof STATS)[number]["key"];

export default function Training({ room }: { room: ReadyRoom }) {
  const { game, tributes, userId } = room;
  const me = tributes.find((t) => t.user_id === userId);
  const isHost = game.host_id === userId;
  const [stats, setStats] = useState<Record<StatKey, number>>({
    strength: me?.strength ?? 3, speed: me?.speed ?? 3, survival: me?.survival ?? 3,
  });
  const [skill, setSkill] = useState<Skill>(me?.skill ?? "fists");
  const [practicing, setPracticing] = useState(false);
  const [practiceSeed, setPracticeSeed] = useState(1);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();

  const used = stats.strength + stats.speed + stats.survival;
  const left = 9 - used;
  const players = tributes.filter((t) => !t.is_bot);
  const ready = players.filter((t) => t.trained).length;

  const adjust = (key: StatKey, delta: number) => {
    const next = stats[key] + delta;
    if (next < 1 || next > 5 || (delta > 0 && left <= 0)) return;
    setStats({ ...stats, [key]: next });
    setSaved(false);
  };

  const save = async () => {
    const ok = await run(() => saveTraining(game.id, { ...stats, skill }));
    if (ok) setSaved(true);
  };

  const practiceWeapon: WeaponId = skill === "spear" || skill === "knives" || skill === "bow" ? skill : "fists";
  const mySetup: FighterSetup = {
    name: me?.name ?? "You", color: districtColor(me?.district ?? 1), hp: 100, weapon: practiceWeapon, skill, ...stats,
  };
  const dummy: FighterSetup = {
    name: "Training Dummy", color: "#a1a1aa", hp: 100, weapon: "fists", skill: "fists", strength: 2, speed: 3, survival: 4,
  };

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
          <Panel className="flex flex-col gap-6">
            <div className="flex items-center gap-4">
              <Avatar t={me} size={56} />
              <div>
                <h2 className="text-2xl font-bold">{me.name}</h2>
                <p className="text-gray-400 text-sm">Tribute of District {me.district}. Prepare yourself.</p>
              </div>
            </div>

            <div>
              <div className="flex justify-between items-baseline mb-3">
                <h3 className="font-semibold text-lg">Attributes</h3>
                <span className={`text-sm font-semibold ${left === 0 ? "text-green-400" : "text-amber-400"}`}>
                  {left === 0 ? "All points spent" : `${left} point${left === 1 ? "" : "s"} left`}
                </span>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                {STATS.map((s) => (
                  <div key={s.key} className="bg-black border border-zinc-800 rounded-xl p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">{s.icon} {s.name}</span>
                      <div className="flex items-center gap-2">
                        <button onClick={() => adjust(s.key, -1)} className="w-8 h-8 rounded-full bg-zinc-800 hover:bg-zinc-700 font-bold" aria-label={`Lower ${s.name}`}>−</button>
                        <span className="w-5 text-center text-xl font-black">{stats[s.key]}</span>
                        <button onClick={() => adjust(s.key, 1)} className="w-8 h-8 rounded-full bg-zinc-800 hover:bg-zinc-700 font-bold" aria-label={`Raise ${s.name}`}>+</button>
                      </div>
                    </div>
                    <div className="flex gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <div key={n} className={`h-2 flex-1 rounded ${n <= stats[s.key] ? "bg-amber-500" : "bg-zinc-800"}`} />
                      ))}
                    </div>
                    <p className="text-xs text-gray-400">{s.text}</p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="font-semibold text-lg mb-3">Skill</h3>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {SKILLS.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => {
                      setSkill(s.id);
                      setSaved(false);
                    }}
                    className={`text-left p-3 rounded-xl border-2 transition ${skill === s.id ? "border-amber-500 bg-amber-950/30" : "border-zinc-800 hover:border-zinc-600"}`}
                  >
                    <div className="font-semibold">{s.name}</div>
                    <div className="text-xs text-gray-400">{s.description}</div>
                  </button>
                ))}
              </div>
              <p className="text-xs text-gray-500 mt-2">
                You enter the arena empty-handed. Find your weapon at the Cornucopia or on the bodies of the fallen. Using the weapon you trained with deals 20% more damage.
              </p>
            </div>

            <div className="flex flex-wrap gap-3 items-center">
              <Button disabled={busy || left !== 0} onClick={save}>
                {saved || (me.trained && !busy && left === 0 && stats.strength === me.strength && stats.speed === me.speed && stats.survival === me.survival && skill === me.skill)
                  ? "Ready ✓"
                  : "Lock in training"}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setPracticeSeed(Math.floor(Math.random() * 1e6));
                  setPracticing(true);
                }}
              >
                ⚔️ Practice fight
              </Button>
              {left !== 0 && <span className="text-sm text-amber-400">Spend all 9 points to lock in.</span>}
            </div>
          </Panel>
        ) : (
          <Panel>
            <p className="text-gray-300">You&apos;re watching these Games as a spectator. The tributes are training…</p>
          </Panel>
        )}

        <section>
          <h2 className="text-xl font-semibold mb-3">The Tributes</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2">
            {DISTRICTS.flatMap((d) => tributes.filter((t) => t.district === d)).map((t) => (
              <div key={t.id} className="flex items-center gap-2 bg-zinc-950 border border-zinc-800 rounded-lg p-2">
                <Avatar t={t} size={32} />
                <div className="min-w-0">
                  <div className={`text-sm truncate ${t.user_id === userId ? "text-amber-400 font-semibold" : ""}`}>{t.name}</div>
                  <div className="text-xs text-gray-500">
                    {t.is_bot ? "🤖 bot" : t.trained ? "✓ ready" : "training…"}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {practicing && (
        <FightArena
          mode="practice"
          me={0}
          a={mySetup}
          b={dummy}
          seed={practiceSeed}
          backdrop="day"
          practiceLevel={0.35}
          onClose={() => setPracticing(false)}
        />
      )}
    </main>
  );
}
