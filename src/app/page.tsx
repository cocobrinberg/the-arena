"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient, ensureSignedIn } from "@/lib/supabase/client";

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
    <main className="min-h-screen bg-black text-white flex flex-col items-center justify-center gap-6 px-4">
      <h1 className="text-5xl sm:text-6xl font-bold tracking-widest text-amber-500 text-center">
        THE ARENA
      </h1>
      <p className="text-gray-400 italic text-center">May the odds be ever in your favor.</p>

      <div className="flex flex-col sm:flex-row gap-4">
        <button
          onClick={createGame}
          disabled={busy}
          className="px-6 py-3 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 rounded font-semibold"
        >
          {busy ? "Creating…" : "Create Game"}
        </button>
        <button
          onClick={() => setShowJoin((s) => !s)}
          className="px-6 py-3 border border-amber-600 hover:bg-amber-600/20 rounded font-semibold"
        >
          Join Game
        </button>
      </div>

      {showJoin && (
        <form onSubmit={joinGame} className="flex gap-2">
          <input
            autoFocus
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            maxLength={4}
            placeholder="CODE"
            className="w-32 px-4 py-3 bg-zinc-900 border border-zinc-700 rounded text-center text-2xl tracking-[0.3em] uppercase focus:outline-none focus:border-amber-500"
          />
          <button
            type="submit"
            disabled={joinCode.trim().length !== 4}
            className="px-5 py-3 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 rounded font-semibold"
          >
            Go
          </button>
        </form>
      )}

      <Link href="/practice" className="text-sm text-gray-500 hover:text-amber-400 underline underline-offset-4">
        Practice fighting first
      </Link>

      {error && <p className="text-red-400 text-sm max-w-sm text-center">{error}</p>}
    </main>
  );
}
