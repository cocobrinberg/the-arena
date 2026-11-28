"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient, ensureSignedIn } from "@/lib/supabase/client";
import { Button } from "@/components/ui";

export default function Home() {
  const router = useRouter();
  const [joinCode, setJoinCode] = useState("");
  const [showJoin, setShowJoin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createGame() {
    setBusy(true);
    setError(null);
    try {
      await ensureSignedIn();
      const { data, error } = await createClient()
        .from("games")
        .insert({})
        .select("code")
        .single();
      if (error) throw error;
      router.push(`/game/${data.code}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setBusy(false);
    }
  }

  function joinGame(e: React.FormEvent) {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (code.length === 4) router.push(`/game/${code}`);
  }

  return (
    <main className="min-h-screen text-white flex flex-col items-center justify-center px-4 py-16">
      <div className="w-full max-w-xl flex flex-col items-center text-center gap-8 animate-[fade-up_0.6s_ease-out]">
        <div className="flex flex-col items-center gap-4">
          <Flame />
          <p className="text-[0.7rem] uppercase tracking-[0.5em] text-amber-500/80">The Capitol presents</p>
          <h1 className="text-5xl sm:text-7xl font-black leading-none whitespace-nowrap text-gilded">
            THE ARENA
          </h1>
          <p className="rule w-full text-xs">◆</p>
          <p className="text-gray-400 italic font-display">May the odds be ever in your favor.</p>
        </div>

        <div className="w-full max-w-md rounded-2xl border border-white/[0.07] bg-zinc-950/70 backdrop-blur-sm p-5 sm:p-6 flex flex-col gap-3 shadow-[0_30px_60px_-30px_rgba(0,0,0,0.9)]">
          <Button onClick={createGame} disabled={busy} className="w-full py-3.5 text-lg">
            {busy ? "Creating…" : "Create a Game"}
          </Button>

          {showJoin ? (
            <form onSubmit={joinGame} className="flex gap-2">
              <input
                autoFocus
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                maxLength={4}
                placeholder="CODE"
                aria-label="Join code"
                className="min-w-0 flex-1 px-4 py-3 bg-black/60 border border-white/10 rounded-xl text-center text-2xl font-mono tracking-[0.4em] uppercase placeholder:text-zinc-700 focus:outline-none focus:border-amber-500/70"
              />
              <Button type="submit" disabled={joinCode.trim().length !== 4}>
                Join
              </Button>
            </form>
          ) : (
            <Button variant="ghost" onClick={() => setShowJoin(true)} className="w-full py-3.5 text-lg">
              Join with a Code
            </Button>
          )}

          {error && <p className="text-red-400 text-sm">{error}</p>}
        </div>

        <Link href="/practice" className="text-sm text-gray-500 hover:text-amber-400 transition tracking-wide">
          New here? <span className="underline underline-offset-4">Practice fighting first</span> →
        </Link>
      </div>
    </main>
  );
}

function Flame() {
  return (
    <svg
      width="44"
      height="56"
      viewBox="0 0 44 56"
      aria-hidden
      className="overflow-visible origin-bottom animate-[flicker_2.4s_ease-in-out_infinite] drop-shadow-[0_0_14px_rgba(245,158,11,0.55)]"
    >
      <defs>
        <linearGradient id="flame" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#b45309" />
          <stop offset="0.5" stopColor="#f59e0b" />
          <stop offset="1" stopColor="#fde68a" />
        </linearGradient>
      </defs>
      <path
        d="M22 2c3 9 14 15 14 30a14 14 0 0 1-28 0c0-7 4-11 6-15 1 5 3 7 5 8-1-9 1-16 3-23z"
        fill="url(#flame)"
      />
    </svg>
  );
}
