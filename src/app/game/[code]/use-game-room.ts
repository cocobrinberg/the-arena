"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient, ensureSignedIn } from "@/lib/supabase/client";
import { getServerTime } from "@/lib/server/actions";
import type { Fight, Game, GameEntry, GameEvent, Tribute } from "@/lib/game";

export type Room = {
  status: "loading" | "ready" | "missing" | "error";
  error: string | null;
  userId: string | null;
  game: Game | null;
  entries: GameEntry[];
  tributes: Tribute[];
  events: GameEvent[];
  fights: Fight[];
  serverOffset: number; // add to Date.now() to get server time
  refresh: () => void;
};

// Loads a game by its join code and keeps everything live via realtime.
export function useGameRoom(code: string): Room {
  const supabase = createClient();
  const [status, setStatus] = useState<Room["status"]>("loading");
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [entries, setEntries] = useState<GameEntry[]>([]);
  const [tributes, setTributes] = useState<Tribute[]>([]);
  const [events, setEvents] = useState<GameEvent[]>([]);
  const [fights, setFights] = useState<Fight[]>([]);
  const [serverOffset, setServerOffset] = useState(0);
  const gameIdRef = useRef<string | null>(null);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const loaders = useCallback(
    () => ({
      game: async (id: string) => {
        const { data } = await supabase.from("games").select("*").eq("id", id).maybeSingle();
        if (data) setGame(data as Game);
        else setStatus("missing");
      },
      entries: async (id: string) => {
        const { data } = await supabase.from("game_entries").select("*").eq("game_id", id).order("joined_at");
        setEntries((data as GameEntry[]) ?? []);
      },
      tributes: async (id: string) => {
        const { data } = await supabase.from("tributes").select("*").eq("game_id", id).order("reap_order");
        setTributes((data as Tribute[]) ?? []);
      },
      events: async (id: string) => {
        const { data } = await supabase
          .from("events").select("*").eq("game_id", id).order("id", { ascending: false }).limit(300);
        setEvents(((data as GameEvent[]) ?? []).reverse());
      },
      fights: async (id: string) => {
        const { data } = await supabase.from("fights").select("*").eq("game_id", id).order("created_at");
        setFights((data as Fight[]) ?? []);
      },
    }),
    [supabase],
  );

  // Coalesce bursts of realtime changes (e.g. 24 tributes updated at once).
  const schedule = useCallback(
    (what: keyof ReturnType<typeof loaders>, delay = 150) => {
      const id = gameIdRef.current;
      if (!id) return;
      clearTimeout(timers.current[what]);
      timers.current[what] = setTimeout(() => void loaders()[what](id), delay);
    },
    [loaders],
  );

  const refresh = useCallback(() => {
    const id = gameIdRef.current;
    if (!id) return;
    const l = loaders();
    void Promise.all([l.game(id), l.entries(id), l.tributes(id), l.events(id), l.fights(id)]);
  }, [loaders]);

  useEffect(() => {
    let cancelled = false;
    let channel: RealtimeChannel | null = null;
    const pending = timers.current;

    (async () => {
      try {
        const uid = await ensureSignedIn();
        const { data: g, error } = await supabase.from("games").select("*").eq("code", code).maybeSingle();
        if (cancelled) return;
        if (error) throw error;
        if (!g) {
          setStatus("missing");
          return;
        }
        gameIdRef.current = g.id;
        setUserId(uid);
        setGame(g as Game);
        const l = loaders();
        await Promise.all([l.entries(g.id), l.tributes(g.id), l.events(g.id), l.fights(g.id)]);
        if (cancelled) return;
        setStatus("ready");

        // Estimate the server clock (for the reaping ceremony timing).
        const t0 = Date.now();
        const server = await getServerTime();
        const t1 = Date.now();
        if (!cancelled) setServerOffset(server - (t0 + t1) / 2);

        const filter = `game_id=eq.${g.id}`;
        channel = supabase
          .channel(`room:${g.id}`)
          .on("postgres_changes", { event: "UPDATE", schema: "public", table: "games", filter: `id=eq.${g.id}` },
            (p) => setGame(p.new as Game))
          .on("postgres_changes", { event: "DELETE", schema: "public", table: "games" }, (p) => {
            if ((p.old as Partial<Game>).id === g.id) setStatus("missing");
          })
          .on("postgres_changes", { event: "*", schema: "public", table: "game_entries", filter }, () => schedule("entries"))
          .on("postgres_changes", { event: "DELETE", schema: "public", table: "game_entries" }, (p) => {
            if ((p.old as Partial<GameEntry>).game_id === g.id) schedule("entries");
          })
          .on("postgres_changes", { event: "*", schema: "public", table: "tributes", filter }, () => schedule("tributes"))
          .on("postgres_changes", { event: "INSERT", schema: "public", table: "events", filter }, () => schedule("events", 100))
          .on("postgres_changes", { event: "*", schema: "public", table: "fights", filter }, () => schedule("fights", 100))
          .subscribe((s) => {
            // After a reconnect, catch up on anything we missed.
            if (s === "SUBSCRIBED") refresh();
          });
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Could not load the game");
        setStatus("error");
      }
    })();

    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      Object.values(pending).forEach(clearTimeout);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [code, supabase, loaders, schedule, refresh]);

  return { status, error, userId, game, entries, tributes, events, fights, serverOffset, refresh };
}
