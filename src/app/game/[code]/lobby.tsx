"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient, ensureSignedIn } from "@/lib/supabase/client";
import {
  DISTRICTS,
  TWISTS,
  tributesPerDistrict,
  type Game,
  type GameEntry,
  type GameMode,
  type Twist,
} from "@/lib/game";

const NAME_KEY = "arena:displayName";

function savedName() {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export default function Lobby() {
  const params = useParams<{ code: string }>();
  const code = params.code.toUpperCase();
  const router = useRouter();
  const supabase = createClient();

  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [entries, setEntries] = useState<GameEntry[]>([]);
  const [name, setName] = useState("");
  const [pickedDistrict, setPickedDistrict] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const refreshEntries = useCallback(
    async (gameId: string) => {
      const { data } = await supabase
        .from("game_entries")
        .select("*")
        .eq("game_id", gameId)
        .order("joined_at");
      setEntries((data as GameEntry[]) ?? []);
    },
    [supabase],
  );

  // Load the game, then keep it live with realtime updates.
  useEffect(() => {
    let cancelled = false;
    let channel: RealtimeChannel | null = null;

    (async () => {
      try {
        const uid = await ensureSignedIn();
        const { data: g, error } = await supabase
          .from("games")
          .select("*")
          .eq("code", code)
          .maybeSingle();
        if (cancelled) return;
        if (error) throw error;
        if (!g) {
          setStatus("missing");
          return;
        }

        setUserId(uid);
        setGame(g as Game);
        setName(savedName());
        await refreshEntries(g.id);
        if (cancelled) return;
        setStatus("ready");

        channel = supabase
          .channel(`lobby:${g.id}`)
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "game_entries", filter: `game_id=eq.${g.id}` },
            () => refreshEntries(g.id),
          )
          .on(
            "postgres_changes",
            { event: "UPDATE", schema: "public", table: "game_entries", filter: `game_id=eq.${g.id}` },
            () => refreshEntries(g.id),
          )
          .on(
            // Deletes can't be filtered server-side; the old row still carries game_id.
            "postgres_changes",
            { event: "DELETE", schema: "public", table: "game_entries" },
            (payload) => {
              if ((payload.old as Partial<GameEntry>).game_id === g.id) refreshEntries(g.id);
            },
          )
          .on(
            "postgres_changes",
            { event: "UPDATE", schema: "public", table: "games", filter: `id=eq.${g.id}` },
            (payload) => setGame(payload.new as Game),
          )
          .on(
            "postgres_changes",
            { event: "DELETE", schema: "public", table: "games" },
            (payload) => {
              if ((payload.old as Partial<Game>).id === g.id) setStatus("missing");
            },
          )
          .subscribe();
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Could not load the game");
        setStatus("error");
      }
    })();

    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel);
    };
  }, [code, supabase, refreshEntries]);

  async function run(action: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    setError(null);
    const { error } = await action();
    if (error) setError(error.message);
    if (game) await refreshEntries(game.id);
    setBusy(false);
  }

  if (status === "loading") {
    return <Screen><p className="text-gray-400">Loading…</p></Screen>;
  }
  if (status === "missing") {
    return (
      <Screen>
        <p className="text-xl">No game found with code <b className="text-amber-500">{code}</b>.</p>
        <Link href="/" className="text-amber-500 underline">Back to the start</Link>
      </Screen>
    );
  }
  if (status === "error" || !game || !userId) {
    return (
      <Screen>
        <p className="text-red-400">{error ?? "Something went wrong."}</p>
        <Link href="/" className="text-amber-500 underline">Back to the start</Link>
      </Screen>
    );
  }

  const isHost = game.host_id === userId;
  const me = entries.find((e) => e.user_id === userId);
  const perDistrict = tributesPerDistrict(game.mode, game.twist);
  const inLobby = game.status === "lobby";

  function join(e: React.FormEvent) {
    e.preventDefault();
    const displayName = name.trim();
    if (!displayName || !pickedDistrict) return;
    try {
      localStorage.setItem(NAME_KEY, displayName);
    } catch {}
    run(() =>
      supabase
        .from("game_entries")
        .insert({ game_id: game!.id, display_name: displayName, district: pickedDistrict }),
    );
  }

  function switchDistrict(district: number) {
    if (!me || me.district === district || !inLobby) return;
    run(() =>
      supabase
        .from("game_entries")
        .update({ district })
        .eq("game_id", game!.id)
        .eq("user_id", userId!),
    );
  }

  function leave() {
    run(() =>
      supabase.from("game_entries").delete().eq("game_id", game!.id).eq("user_id", userId!),
    ).then(() => {
      if (!isHost) router.push("/");
    });
  }

  function updateSettings(mode: GameMode, twist: Twist | null) {
    const t = mode === "quell" ? (twist ?? "double_trouble") : null;
    run(() =>
      supabase
        .from("games")
        .update({ mode, twist: t, per_district: tributesPerDistrict(mode, t) })
        .eq("id", game!.id),
    );
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }

  return (
    <main className="min-h-screen bg-black text-white px-4 py-8">
      <div className="max-w-5xl mx-auto flex flex-col gap-8">
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <Link href="/" className="text-sm text-gray-500 hover:text-gray-300">← THE ARENA</Link>
            <h1 className="text-3xl font-bold tracking-wide text-amber-500">
              {game.mode === "quell" ? "Quarter Quell" : "The Games"} Lobby
            </h1>
            <p className="text-gray-400">
              {entries.length} {entries.length === 1 ? "name" : "names"} in the bowls ·{" "}
              {perDistrict * DISTRICTS.length} tributes will be reaped
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-xs uppercase text-gray-500">Join code</div>
              <div className="text-4xl font-mono font-bold tracking-[0.3em] text-amber-400">{game.code}</div>
            </div>
            <button
              onClick={copyInvite}
              className="px-3 py-2 text-sm border border-zinc-700 hover:border-amber-500 rounded"
            >
              {copied ? "Copied!" : "Copy link"}
            </button>
          </div>
        </header>

        {error && <p className="text-red-400 text-sm">{error}</p>}

        {/* Join form */}
        {!me && inLobby && (
          <form onSubmit={join} className="bg-zinc-900 border border-zinc-800 rounded-lg p-5 flex flex-col gap-4">
            <h2 className="text-xl font-semibold">Enter your name in the bowl</h2>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={24}
              placeholder="Your tribute's name"
              className="px-4 py-3 bg-black border border-zinc-700 rounded focus:outline-none focus:border-amber-500"
            />
            <div>
              <p className="text-sm text-gray-400 mb-2">Choose your district:</p>
              <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-12 gap-2">
                {DISTRICTS.map((d) => (
                  <button
                    type="button"
                    key={d}
                    onClick={() => setPickedDistrict(d)}
                    className={`py-3 rounded font-bold border ${
                      pickedDistrict === d
                        ? "bg-amber-600 border-amber-500"
                        : "bg-black border-zinc-700 hover:border-amber-500"
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="submit"
              disabled={busy || !name.trim() || !pickedDistrict}
              className="self-start px-6 py-3 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 rounded font-semibold"
            >
              Enter the reaping
            </button>
          </form>
        )}

        {!inLobby && (
          <p className="bg-zinc-900 border border-amber-700 rounded-lg p-4 text-amber-300">
            The reaping has begun. The lobby is closed.
          </p>
        )}

        {/* Host settings */}
        <section className="bg-zinc-900 border border-zinc-800 rounded-lg p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-xl font-semibold">Game settings</h2>
            {!isHost && <span className="text-xs text-gray-500">Only the host can change these</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {(["standard", "quell"] as const).map((m) => (
              <button
                key={m}
                disabled={!isHost || busy || !inLobby}
                onClick={() => updateSettings(m, game.twist)}
                className={`px-4 py-2 rounded border font-semibold disabled:cursor-default ${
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
                  disabled={!isHost || busy || !inLobby}
                  onClick={() => updateSettings("quell", t.id)}
                  className={`text-left p-3 rounded border disabled:cursor-default ${
                    game.twist === t.id ? "bg-amber-900/40 border-amber-500" : "border-zinc-700 enabled:hover:border-amber-500"
                  }`}
                >
                  <div className="font-semibold">{t.name}</div>
                  <div className="text-sm text-gray-400">{t.description}</div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* District bowls */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-xl font-semibold">The district bowls</h2>
            {me && inLobby && <span className="text-sm text-gray-500">Click a district to move your name</span>}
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
                    disabled={!me || mine || busy || !inLobby}
                    className={`text-left p-4 rounded-lg border min-h-28 disabled:cursor-default ${
                      mine ? "border-amber-500 bg-amber-950/30" : "border-zinc-800 bg-zinc-950 enabled:hover:border-zinc-600"
                    }`}
                  >
                    <div className="flex flex-wrap justify-between items-baseline gap-x-2">
                      <span className="font-bold text-lg whitespace-nowrap">District {d}</span>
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
                    </ul>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Actions */}
        <footer className="flex flex-wrap gap-3 items-center">
          {isHost && (
            <button
              disabled
              title="Coming in the next step"
              className="px-6 py-3 bg-amber-600 disabled:opacity-40 rounded font-semibold"
            >
              Begin the Reaping (next step)
            </button>
          )}
          {me && inLobby && (
            <button
              onClick={leave}
              disabled={busy}
              className="px-4 py-3 border border-zinc-700 hover:border-red-500 rounded text-sm"
            >
              Take my name out
            </button>
          )}
        </footer>
      </div>
    </main>
  );
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-black text-white flex flex-col items-center justify-center gap-4 px-4 text-center">
      {children}
    </main>
  );
}
