"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { beginReaping } from "@/lib/server/actions";
import { DISTRICTS, TWISTS, tributesPerDistrict, type GameMode, type Twist } from "@/lib/game";
import { Button, Panel, districtColor, useAction } from "@/components/ui";
import type { ReadyRoom } from "./room";

const NAME_KEY = "arena:displayName";

function savedName() {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export default function Lobby({ room }: { room: ReadyRoom }) {
  const { game, entries, userId } = room;
  const router = useRouter();
  const supabase = createClient();
  const [name, setName] = useState(savedName);
  const [pickedDistrict, setPickedDistrict] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const { busy, error, run, setError } = useAction();

  const isHost = game.host_id === userId;
  const me = entries.find((e) => e.user_id === userId);
  const perDistrict = tributesPerDistrict(game.mode, game.twist);
  const total = perDistrict * DISTRICTS.length;

  async function write(action: () => PromiseLike<{ error: { message: string } | null }>) {
    return run(async () => {
      const { error } = await action();
      room.refresh();
      return error ? { ok: false, error: error.message } : { ok: true };
    });
  }

  function join(e: React.FormEvent) {
    e.preventDefault();
    const displayName = name.trim();
    if (!displayName || !pickedDistrict) return;
    if (entries.some((x) => x.display_name.toLowerCase() === displayName.toLowerCase())) {
      setError("Someone already has that name. Pick another.");
      return;
    }
    try {
      localStorage.setItem(NAME_KEY, displayName);
    } catch {}
    void write(() =>
      supabase.from("game_entries").insert({ game_id: game.id, display_name: displayName, district: pickedDistrict }),
    );
  }

  function switchDistrict(district: number) {
    if (!me || me.district === district) return;
    void write(() =>
      supabase.from("game_entries").update({ district }).eq("game_id", game.id).eq("user_id", userId),
    );
  }

  function leave() {
    void write(() => supabase.from("game_entries").delete().eq("game_id", game.id).eq("user_id", userId)).then(() => {
      if (!isHost) router.push("/");
    });
  }

  function updateSettings(mode: GameMode, twist: Twist | null) {
    const t = mode === "quell" ? (twist ?? "double_trouble") : null;
    void write(() =>
      supabase.from("games").update({ mode, twist: t, per_district: tributesPerDistrict(mode, t) }).eq("id", game.id),
    );
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }

  const humans = entries.length;
  const reapedHumans = DISTRICTS.reduce((s, d) => s + Math.min(perDistrict, entries.filter((e) => e.district === d).length), 0);

  return (
    <main className="min-h-screen bg-black text-white px-4 py-8">
      <div className="max-w-5xl mx-auto flex flex-col gap-6">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <Link href="/" className="text-sm text-gray-500 hover:text-gray-300">← THE ARENA</Link>
            <h1 className="text-3xl font-bold tracking-wide text-amber-500">
              {game.mode === "quell" ? "Quarter Quell" : "The Games"} Lobby
            </h1>
            <p className="text-gray-400">
              {humans} {humans === 1 ? "name" : "names"} in the bowls · {total} tributes will be reaped
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-xs uppercase text-gray-500">Join code</div>
              <div className="text-4xl font-mono font-bold tracking-[0.3em] text-amber-400">{game.code}</div>
            </div>
            <Button variant="ghost" onClick={copyInvite} className="text-sm px-3 py-2">
              {copied ? "Copied!" : "Copy link"}
            </Button>
          </div>
        </header>

        {error && <p className="text-red-400 text-sm">{error}</p>}

        {!me && (
          <Panel>
            <form onSubmit={join} className="flex flex-col gap-4">
              <h2 className="text-xl font-semibold">Enter your name in the bowl</h2>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={24}
                placeholder="Your tribute's name"
                className="px-4 py-3 bg-black border border-zinc-700 rounded-lg focus:outline-none focus:border-amber-500"
              />
              <div>
                <p className="text-sm text-gray-400 mb-2">Choose your district:</p>
                <div className="grid grid-cols-6 md:grid-cols-12 gap-2">
                  {DISTRICTS.map((d) => (
                    <button
                      type="button"
                      key={d}
                      onClick={() => setPickedDistrict(d)}
                      className="py-3 rounded-lg font-bold border-2 transition"
                      style={{
                        borderColor: pickedDistrict === d ? districtColor(d) : "#3f3f46",
                        background: pickedDistrict === d ? `${districtColor(d)}33` : "black",
                      }}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
              <Button type="submit" disabled={busy || !name.trim() || !pickedDistrict} className="self-start">
                Enter the reaping
              </Button>
              {isHost && (
                <p className="text-xs text-gray-500">
                  As host you can also just watch: start the reaping without entering, and bots fill every spot.
                </p>
              )}
            </form>
          </Panel>
        )}

        <Panel className="flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-xl font-semibold">Game settings</h2>
            {!isHost && <span className="text-xs text-gray-500">Only the host can change these</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {(["standard", "quell"] as const).map((m) => (
              <button
                key={m}
                disabled={!isHost || busy}
                onClick={() => updateSettings(m, game.twist)}
                className={`px-4 py-2 rounded-lg border font-semibold disabled:cursor-default ${
                  game.mode === m ? "bg-amber-600 border-amber-500" : "border-zinc-700 enabled:hover:border-amber-500"
                }`}
              >
                {m === "standard" ? "Standard (24)" : "Quarter Quell"}
              </button>
            ))}
          </div>
          {game.mode === "quell" && (
            <div className="grid sm:grid-cols-2 gap-2">
              {TWISTS.map((t) => (
                <button
                  key={t.id}
                  disabled={!isHost || busy}
                  onClick={() => updateSettings("quell", t.id)}
                  className={`text-left p-3 rounded-lg border disabled:cursor-default ${
                    game.twist === t.id ? "bg-amber-900/40 border-amber-500" : "border-zinc-700 enabled:hover:border-amber-500"
                  }`}
                >
                  <div className="font-semibold">{t.name}</div>
                  <div className="text-sm text-gray-400">{t.description}</div>
                </button>
              ))}
            </div>
          )}
        </Panel>

        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-xl font-semibold">The district bowls</h2>
            {me && <span className="text-sm text-gray-500">Click a district to move your name</span>}
          </div>
          {!me && !isHost ? (
            <p className="text-gray-500">Enter your name above to see who&apos;s in each bowl.</p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3">
              {DISTRICTS.map((d) => {
                const names = entries.filter((e) => e.district === d);
                const mine = me?.district === d;
                return (
                  <button
                    key={d}
                    onClick={() => switchDistrict(d)}
                    disabled={!me || mine || busy}
                    className="text-left p-4 rounded-xl border-2 min-h-28 disabled:cursor-default bg-zinc-950 enabled:hover:bg-zinc-900 transition"
                    style={{ borderColor: mine ? districtColor(d) : "#27272a" }}
                  >
                    <div className="flex flex-wrap justify-between items-baseline gap-x-2">
                      <span className="font-bold text-lg whitespace-nowrap" style={{ color: districtColor(d) }}>
                        District {d}
                      </span>
                      <span className="text-xs text-gray-500">{perDistrict} reaped</span>
                    </div>
                    <ul className="mt-2 text-sm">
                      {names.length === 0 && <li className="text-gray-600 italic">Empty: bots will be reaped</li>}
                      {names.map((n) => (
                        <li key={n.user_id} className={n.user_id === userId ? "text-amber-400" : "text-gray-300"}>
                          {n.display_name}
                          {n.user_id === game.host_id && <span className="text-gray-500"> (host)</span>}
                          {n.user_id === userId && " (you)"}
                        </li>
                      ))}
                      {names.length > perDistrict && (
                        <li className="text-xs text-amber-600 mt-1">Only {perDistrict} will be drawn. The rest may volunteer!</li>
                      )}
                    </ul>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <HowToPlay />

        <footer className="flex flex-wrap gap-3 items-center sticky bottom-0 bg-black/90 py-3 border-t border-zinc-900">
          {isHost ? (
            <>
              <Button disabled={busy} onClick={() => run(() => beginReaping(game.id))}>
                Begin the Reaping
              </Button>
              <span className="text-sm text-gray-500">
                {reapedHumans} player{reapedHumans === 1 ? "" : "s"} + {total - reapedHumans} bots
              </span>
            </>
          ) : (
            <span className="text-gray-400 text-sm">Waiting for the host to begin the reaping…</span>
          )}
          {me && (
            <Button variant="danger" onClick={leave} disabled={busy} className="text-sm ml-auto">
              Take my name out
            </Button>
          )}
        </footer>
      </div>
    </main>
  );
}

function HowToPlay() {
  return (
    <details className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 group">
      <summary className="cursor-pointer font-semibold text-amber-500">How to play</summary>
      <ol className="mt-3 space-y-2 text-sm text-gray-300 list-decimal list-inside">
        <li><b>The Reaping:</b> names are drawn from each district&apos;s bowl. Not drawn? You can volunteer to take someone&apos;s place.</li>
        <li><b>Training:</b> spread 9 points across Strength, Speed and Survival, and pick your weapon skill. Try a practice fight.</li>
        <li><b>The Arena:</b> every round you get a story scene and choose what to do. Choices can find you food, weapons, allies, or enemies.</li>
        <li><b>Fights:</b> run into another tribute and a real-time fight begins. Hit, block, dodge, or hold against the edge to escape.</li>
        <li><b>Survive:</b> watch your health and hunger. The arena gets deadlier every day. Last tribute standing wins.</li>
      </ol>
    </details>
  );
}
