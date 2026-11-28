"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import type { WeaponId } from "@/lib/game";
import { WEAPONS, type FighterSetup } from "@/lib/fight/sim";
import { Button } from "@/components/ui";

const FightArena = dynamic(() => import("@/components/fight/fight-arena"), { ssr: false });

const LEVELS = [
  { name: "Training dummy", level: 0.15 },
  { name: "Tribute", level: 0.45 },
  { name: "Career", level: 0.85 },
];

export default function PracticePage() {
  const [weapon, setWeapon] = useState<WeaponId>("spear");
  const [foe, setFoe] = useState<WeaponId>("knives");
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(0);
  const [fighting, setFighting] = useState(false);

  const me: FighterSetup = {
    name: "You", color: "#f59e0b", hp: 100, weapon,
    skill: weapon === "axe" ? "fists" : weapon, strength: 3, speed: 3, survival: 3,
  };
  const them: FighterSetup = {
    name: LEVELS[level].name, color: "#ef4444", hp: 100, weapon: foe,
    skill: foe === "axe" ? "fists" : foe, strength: 3, speed: 3, survival: 3,
  };

  return (
    <main className="min-h-screen text-white px-4 py-8">
      <div className="max-w-2xl mx-auto flex flex-col gap-6">
        <Link href="/" className="text-sm text-gray-500 hover:text-gray-300">← THE ARENA</Link>
        <h1 className="text-4xl sm:text-5xl font-black text-gilded">Practice Arena</h1>
        <p className="text-gray-400">Learn to fight before the Games begin.</p>

        <Picker label="Your weapon" value={weapon} onChange={setWeapon} />
        <Picker label="Opponent's weapon" value={foe} onChange={setFoe} />
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-gray-500 mb-2">Opponent</p>
          <div className="flex flex-wrap gap-2">
            {LEVELS.map((l, i) => (
              <button
                key={l.name}
                onClick={() => setLevel(i)}
                className={`px-4 py-2 rounded-xl border transition ${level === i ? "border-amber-500/80 bg-amber-500/15 text-amber-200 shadow-[0_0_20px_-6px_rgba(245,158,11,0.6)]" : "border-white/10 bg-white/[0.02] text-gray-300 hover:border-white/25"}`}
              >
                {l.name}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.07] bg-zinc-950/70 p-4 text-sm text-gray-300 space-y-1.5 [&_b]:text-amber-300/90 [&_b]:font-semibold">
          <p><b>Move</b> A / D · <b>Sprint</b> Shift · <b>Jump</b> W</p>
          <p><b>Hit</b> J (fast) · <b>Weapon</b> K (slow, powerful; shoots with a bow) · <b>Throw</b> I</p>
          <p><b>Dodge</b> Space · <b>Block</b> hold L</p>
          <p><b>Escape</b> hold against the edge of the arena</p>
          <p className="text-gray-500">
            On a phone: joystick on the left (hold it pushed to sprint, flick up to jump). On the right: Weapon, Hit,
            Throw, and Dodge (hold it to block).
          </p>
        </div>

        <Button onClick={() => { setRound((r) => r + 1); setFighting(true); }} className="text-lg py-3">
          ⚔️ Fight
        </Button>
      </div>

      {fighting && (
        <FightArena
          key={round}
          mode="practice"
          me={0}
          a={me}
          b={them}
          seed={round * 7919}
          backdrop={round % 3 === 0 ? "night" : round % 3 === 1 ? "day" : "bloodbath"}
          practiceLevel={LEVELS[level].level}
          onClose={() => setFighting(false)}
        />
      )}
    </main>
  );
}

function Picker({ label, value, onChange }: { label: string; value: WeaponId; onChange: (w: WeaponId) => void }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-[0.2em] text-gray-500 mb-2">{label}</p>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(WEAPONS) as WeaponId[]).map((w) => (
          <button
            key={w}
            onClick={() => onChange(w)}
            className={`px-4 py-2 rounded-xl border transition ${value === w ? "border-amber-500/80 bg-amber-500/15 text-amber-200 shadow-[0_0_20px_-6px_rgba(245,158,11,0.6)]" : "border-white/10 bg-white/[0.02] text-gray-300 hover:border-white/25"}`}
          >
            {WEAPONS[w].name}
          </button>
        ))}
      </div>
    </div>
  );
}
