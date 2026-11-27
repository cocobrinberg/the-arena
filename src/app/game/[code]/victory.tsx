"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient, ensureSignedIn } from "@/lib/supabase/client";
import { sfx } from "@/lib/sfx";
import { ITEMS, fightingWeapon } from "@/lib/game";
import { Avatar, Button, Panel } from "@/components/ui";
import type { ReadyRoom } from "./room";

export default function Victory({ room }: { room: ReadyRoom }) {
  const { game, tributes, userId } = room;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const winner = tributes.find((t) => t.id === game.winner_tribute_id);
  const me = tributes.find((t) => t.user_id === userId);
  const standings = [...tributes].sort((a, b) => (a.place ?? 999) - (b.place ?? 999));
  const topKiller = [...tributes].sort((a, b) => b.kills - a.kills)[0];
  const iWon = !!me && me.id === winner?.id;

  useEffect(() => {
    sfx.chime();
  }, []);

  async function newGame() {
    setBusy(true);
    try {
      await ensureSignedIn();
      const { data } = await createClient()
        .from("games")
        .insert({ mode: game.mode, twist: game.twist, per_district: game.per_district })
        .select("code")
        .single();
      if (data) router.push(`/game/${data.code}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-gradient-to-b from-amber-950/60 via-black to-black text-white px-4 py-8">
      <div className="max-w-4xl mx-auto flex flex-col gap-8">
        {winner && (
          <section className="text-center flex flex-col items-center gap-4 pt-6 animate-[pop_0.6s_ease-out]">
            <div className="text-6xl">👑</div>
            <p className="uppercase tracking-[0.4em] text-amber-500 text-sm">The Victor</p>
            <Avatar t={winner} size={96} />
            <h1 className="text-5xl sm:text-6xl font-black">{winner.name}</h1>
            <p className="text-xl text-gray-300">
              District {winner.district} · {winner.kills} kill{winner.kills === 1 ? "" : "s"} ·{" "}
              {ITEMS[fightingWeapon(winner)].emoji} {ITEMS[fightingWeapon(winner)].name}
            </p>
            {iWon && <p className="text-2xl font-bold text-amber-400">That&apos;s you! You won the Games!</p>}
            {me && !iWon && <p className="text-gray-400">You placed #{me.place ?? "?"} of {tributes.length}.</p>}
          </section>
        )}

        <div className="grid sm:grid-cols-3 gap-3 text-center">
          <Stat label="Days survived" value={String(game.day)} />
          <Stat label="Tributes" value={String(tributes.length)} />
          <Stat label="Deadliest" value={topKiller && topKiller.kills > 0 ? `${topKiller.name} (${topKiller.kills})` : "No one"} />
        </div>

        <Panel>
          <h2 className="text-xl font-semibold mb-3">Final standings</h2>
          <ol className="divide-y divide-zinc-800">
            {standings.map((t) => (
              <li key={t.id} className={`flex items-center gap-3 py-2 ${t.user_id === userId ? "text-amber-400" : ""}`}>
                <span className="w-8 text-right font-mono text-gray-500">#{t.place ?? "–"}</span>
                <Avatar t={t} size={28} />
                <span className="flex-1 min-w-0 truncate">
                  {t.name} <span className="text-gray-500 text-sm">D{t.district}{t.is_bot ? " · bot" : ""}</span>
                </span>
                <span className="text-sm text-gray-400 hidden sm:block truncate max-w-56">
                  {t.alive ? "Victor" : `day ${t.died_day}, ${t.killed_by}`}
                </span>
                <span className="text-sm w-10 text-right">{t.kills ? `⚔️${t.kills}` : ""}</span>
              </li>
            ))}
          </ol>
        </Panel>

        <div className="flex flex-wrap gap-3 justify-center pb-8">
          <Button disabled={busy} onClick={newGame}>Play again</Button>
          <Link href="/"><Button variant="ghost">Home</Button></Link>
        </div>
      </div>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-4">
      <div className="text-2xl font-black truncate">{value}</div>
      <div className="text-xs uppercase tracking-widest text-gray-500">{label}</div>
    </div>
  );
}
