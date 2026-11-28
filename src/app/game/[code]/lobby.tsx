"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { beginReaping } from "@/lib/server/actions";
import { DISTRICTS, MAX_PLAYERS, TWISTS, tributesPerDistrict, type GameMode, type Twist } from "@/lib/game";
import { Button, Panel, useAction } from "@/components/ui";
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
    if (!displayName) return;
    if (entries.length >= MAX_PLAYERS) {
      setError(`This game is full: at most ${MAX_PLAYERS} players (2 per district).`);
      return;
    }
    if (entries.some((x) => x.display_name.toLowerCase() === displayName.toLowerCase())) {
      setError("Someone already has that name. Pick another.");
      return;
    }
    try {
      localStorage.setItem(NAME_KEY, displayName);
    } catch {}
    void write(() =>
      // The real district is drawn at the reaping; this is just a placeholder.
      supabase.from("game_entries").insert({ game_id: game.id, display_name: displayName, district: 1 }),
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
  const reapedHumans = Math.min(humans, MAX_PLAYERS);

  return (
    <main className="min-h-screen text-white px-4 py-8">
      <div className="max-w-5xl mx-auto flex flex-col gap-6">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <Link href="/" className="text-sm text-gray-500 hover:text-gray-300">← THE ARENA</Link>
            <h1 className="text-3xl sm:text-4xl font-black text-gilded">
              {game.mode === "quell" ? "Quarter Quell" : "The Games"} Lobby
            </h1>
            <p className="text-gray-400">
              {humans} {humans === 1 ? "name" : "names"} in the bowls · {total} tributes will be reaped
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-xs uppercase text-gray-500">Join code</div>
              <div className="text-4xl font-mono font-bold tracking-[0.3em] text-amber-300 drop-shadow-[0_0_12px_rgba(245,158,11,0.4)]">{game.code}</div>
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
                className="px-4 py-3 bg-black/50 border border-white/10 rounded-xl focus:outline-none focus:border-amber-500/70"
              />
              <p className="text-sm text-gray-400">
                You don&apos;t choose your district. At the reaping the Capitol sends every player to one, and never
                more than two players to the same district.
              </p>
              <Button type="submit" disabled={busy || !name.trim()} className="self-start">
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
                  game.mode === m ? "bg-amber-500/15 border-amber-500/80 text-amber-200" : "border-white/10 text-gray-300 enabled:hover:border-white/25"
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
                    game.twist === t.id ? "bg-amber-500/10 border-amber-500/70" : "border-white/10 enabled:hover:border-white/25"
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
            <h2 className="text-xl font-semibold">Names in the bowl</h2>
            <span className="text-sm text-gray-500">{humans}/{MAX_PLAYERS} players · districts are drawn at the reaping</span>
          </div>
          {!me && !isHost ? (
            <p className="text-gray-500">Enter your name above to see who else is in.</p>
          ) : entries.length === 0 ? (
            <p className="text-gray-600 italic">No one yet. Empty spots are filled by computer tributes.</p>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2">
              {entries.map((n) => (
                <li
                  key={n.user_id}
                  className={`px-3 py-2 rounded-xl border bg-zinc-950/70 text-sm truncate ${n.user_id === userId ? "border-amber-500/70 text-amber-300" : "border-white/[0.07] text-gray-300"}`}
                >
                  {n.display_name}
                  {n.user_id === game.host_id && <span className="text-gray-500"> (host)</span>}
                  {n.user_id === userId && " (you)"}
                </li>
              ))}
            </ul>
          )}
        </section>

        <HowToPlay />

        <footer className="flex flex-wrap gap-3 items-center sticky bottom-0 bg-black/70 backdrop-blur-md py-3 border-t border-white/[0.06]">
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
    <details className="rounded-2xl border border-white/[0.07] bg-zinc-950/70 p-4 group">
      <summary className="cursor-pointer font-semibold text-amber-500">How to play</summary>
      <ol className="mt-3 space-y-2 text-sm text-gray-300 list-decimal list-inside">
        <li><b>The Reaping:</b> every player is sent to a district (never more than two per district) and the names are read out.</li>
        <li><b>Training:</b> spend your training sessions at the stations. How well you do there sets your Strength, Speed, Survival and weapon skill.</li>
        <li><b>The Arena:</b> walk the map, grab supplies, and talk to the tributes you meet. Make allies, trade news, or pick a fight.</li>
        <li><b>Fights:</b> run into another tribute and a real-time fight begins. Hit, block, dodge, or hold against the edge to escape.</li>
        <li><b>Survive:</b> watch your health and hunger. The arena gets deadlier every day. Last tribute standing wins.</li>
      </ol>
    </details>
  );
}
