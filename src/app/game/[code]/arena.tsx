"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { arenaTick, attackTribute, fightLoadout, reportFight } from "@/lib/server/actions";
import { fighterSetup } from "@/lib/engine/engine";
import { isMuted, setMuted, sfx } from "@/lib/sfx";
import {
  DISTRICTS, ITEMS, ZONES, fightingWeapon, phaseEndsAt, phaseLabel,
  type Fight, type GameEvent, type Personality, type Tribute, type Zone,
} from "@/lib/game";
import { Avatar, Bar, Button, Panel, healthColor, useAction } from "@/components/ui";
import { arenaTheme } from "@/lib/explore/themes";
import { flushExplore } from "@/lib/explore/flush";
import { WEAPONS, type FighterSetup } from "@/lib/fight/sim";
import type { ReadyRoom } from "./room";

const FightArena = dynamic(() => import("@/components/fight/fight-arena"), { ssr: false });
const ExploreMap = dynamic(() => import("@/components/explore/explore-map"), { ssr: false });

const BOLDNESS: Record<Personality, number> = { hunter: 0.8, survivor: 0.35, schemer: 0.6 };

const PHASE_STYLE = {
  bloodbath: { bg: "from-red-950/70", accent: "text-red-400" },
  day: { bg: "from-amber-950/50", accent: "text-amber-400" },
  night: { bg: "from-indigo-950/70", accent: "text-indigo-300" },
  reaping: { bg: "from-zinc-900", accent: "text-amber-400" },
} as const;

export default function Arena({ room }: { room: ReadyRoom }) {
  const { game, tributes, events, fights, userId } = room;
  const isHost = game.host_id === userId;
  const me = tributes.find((t) => t.user_id === userId) ?? null;
  const living = tributes.filter((t) => t.alive);
  const style = PHASE_STYLE[game.phase];
  const byId = useMemo(() => new Map(tributes.map((t) => [t.id, t])), [tributes]);

  // Cannon fire when someone dies; the fallen alert at the end of each night.
  const seen = useRef<number | null>(null);
  const [fallenAlert, setFallenAlert] = useState<GameEvent | null>(null);
  useEffect(() => {
    const maxId = events.reduce((m, e) => Math.max(m, e.id), 0);
    if (seen.current !== null) {
      const fresh = events.filter((e) => e.id > seen.current!);
      if (fresh.some((e) => e.kind === "death")) sfx.cannon();
      const dawn = fresh.find((e) => e.kind === "cannon");
      if (dawn) queueMicrotask(() => setFallenAlert(dawn));
    }
    seen.current = maxId;
  }, [events]);

  // The arena runs on its own clock: every browser nudges the server along.
  useEffect(() => {
    let stop = false;
    let id: ReturnType<typeof setTimeout>;
    const loop = () => {
      id = setTimeout(async () => {
        await arenaTick(game.id).catch(() => null);
        if (!stop) loop();
      }, 3000 + Math.random() * 2000);
    };
    loop();
    return () => {
      stop = true;
      clearTimeout(id);
    };
  }, [game.id]);

  // Keep a fight on screen after it's settled until the player closes it.
  const [opened, setOpened] = useState<string[]>([]);
  const onAttack = useCallback(async (id: string) => {
    const r = await attackTribute(game.id, id).catch(() => ({ ok: false as const, error: "Couldn't reach the server." }));
    if (!r.ok) return r.error;
    if (r.fightId) setOpened((o) => [...o, r.fightId!]); // you started it: straight into the fight
    return null;
  }, [game.id]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const activeFight = me
    ? fights.find(
        (f) =>
          (f.a_id === me.id || f.b_id === me.id) &&
          !dismissed.includes(f.id) &&
          (f.status === "pending" || opened.includes(f.id)),
      ) ?? null
    : null;
  // The fallen (and spectators) can watch any fight that's still going.
  const canWatch = !me || !me.alive;
  const [watchingId, setWatchingId] = useState<string | null>(null);
  const watched = canWatch && !activeFight ? fights.find((f) => f.id === watchingId) ?? null : null;
  const closeFallen = useCallback(() => setFallenAlert(null), []);

  return (
    <main className={`min-h-screen bg-gradient-to-b ${style.bg} via-black to-black text-white px-3 sm:px-4 py-5 pb-28`}>
      <div className="max-w-6xl mx-auto flex flex-col gap-5">
        <TopBar room={room} living={living.length} />

        <div className="grid lg:grid-cols-[1fr_22rem] gap-5 items-start">
          <div className="flex flex-col gap-5 min-w-0">
            {me ? <MyTribute t={me} ally={me.ally_id ? byId.get(me.ally_id) ?? null : null} total={tributes.length} /> : (
              <Panel><p className="text-gray-300">👁️ You&apos;re watching these Games as a spectator.</p></Panel>
            )}
            {me?.alive && <SceneCard room={room} me={me} paused={!!activeFight} onAttack={onAttack} />}
            {<FightsUnderway fights={fights} byId={byId} onWatch={canWatch ? setWatchingId : undefined} />}
          </div>
          <div className="flex flex-col gap-5">
            <EventFeed events={events} />
          </div>
        </div>

        <TributeBoard tributes={tributes} userId={userId} />
      </div>

      {activeFight && me && (
        <FightPrompt
          key={activeFight.id}
          fight={activeFight}
          me={me}
          byId={byId}
          phase={game.phase}
          open={opened.includes(activeFight.id)}
          onOpen={() => setOpened((o) => [...o, activeFight.id])}
          onClose={() => setDismissed((d) => [...d, activeFight.id])}
        />
      )}
      {watched && (
        <WatchFight key={watched.id} fight={watched} byId={byId} phase={game.phase} onClose={() => setWatchingId(null)} />
      )}
      {fallenAlert && <FallenAlert event={fallenAlert} byId={byId} onClose={closeFallen} />}
      {isHost && <HostBar room={room} />}
    </main>
  );
}

// -------------------------------------------------------------------- top

function TopBar({ room, living }: { room: ReadyRoom; living: number }) {
  const { game, tributes } = room;
  const [muted, setMutedState] = useState(isMuted);
  const style = PHASE_STYLE[game.phase];
  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-gray-500">
            {game.mode === "quell" ? "Quarter Quell" : "The Games"} · {game.code} · {arenaTheme(game.id).name}
          </p>
          <h1 className={`text-3xl sm:text-4xl font-black ${style.accent}`}>{phaseLabel(game.phase, game.day)}</h1>
          <PhaseClock room={room} />
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-3xl font-black">{living}<span className="text-gray-500 text-lg">/{tributes.length}</span></div>
            <div className="text-xs text-gray-500 uppercase">alive</div>
          </div>
          <button
            onClick={() => {
              setMuted(!muted);
              setMutedState(!muted);
            }}
            className="w-10 h-10 rounded-full border border-zinc-700 hover:border-amber-500"
            aria-label={muted ? "Unmute" : "Mute"}
          >
            {muted ? "🔇" : "🔊"}
          </button>
        </div>
      </div>
      {game.arena_event && (
        <div className="rounded-xl border border-red-800 bg-red-950/50 px-4 py-3 animate-[fade-up_0.4s_ease-out]">
          <b className="text-red-300">⚠️ {game.arena_event.title}</b>{" "}
          <span className="text-red-100/80">in {game.arena_event.zones.map((z) => ZONES[z].name).join(" and ")}.</span>
        </div>
      )}
      {game.closed_zones.length > 0 && (
        <p className="text-xs text-orange-300/80">
          Closed: {game.closed_zones.map((z) => ZONES[z].name).join(", ")}
        </p>
      )}
    </header>
  );
}

function PhaseClock({ room }: { room: ReadyRoom }) {
  const { game, serverOffset } = room;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const ends = phaseEndsAt(game);
  if (!ends) return null;
  const left = Math.max(0, Math.round((ends - (now + serverOffset)) / 1000));
  const next = game.phase === "night" ? "dawn" : "nightfall";
  return (
    <p className="text-sm text-gray-400 tabular-nums">
      {left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} until ${next}` : `${next[0].toUpperCase()}${next.slice(1)} is coming…`}
    </p>
  );
}

// ----------------------------------------------------------------- my status

function MyTribute({ t, ally, total }: { t: Tribute; ally: Tribute | null; total: number }) {
  if (!t.alive) {
    return (
      <Panel className="border-red-900/60 text-center flex flex-col items-center gap-2">
        <Avatar t={t} size={64} dim />
        <h2 className="text-2xl font-black text-red-400">You have fallen</h2>
        <p className="text-gray-300">
          {t.name} was killed by <b>{t.killed_by}</b> on day {t.died_day}. You placed{" "}
          <b className="text-amber-400">#{t.place}</b> of {total}{t.kills ? ` with ${t.kills} kill${t.kills > 1 ? "s" : ""}` : ""}.
        </p>
        <p className="text-sm text-gray-500">Stay and watch who wins. You can tune in to any fight while it&apos;s happening.</p>
      </Panel>
    );
  }
  const weapon = fightingWeapon(t);
  return (
    <Panel className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <Avatar t={t} size={52} />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 className="text-xl font-bold truncate">{t.name}</h2>
            <span className="text-sm text-gray-400">District {t.district}</span>
          </div>
          <p className="text-sm text-gray-400">
            📍 {ZONES[(t.location ?? "cornucopia") as Zone].name} · {ITEMS[weapon].emoji} {ITEMS[weapon].name}
            {t.kills > 0 && <> · ⚔️ {t.kills} kill{t.kills > 1 ? "s" : ""}</>}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Bar label="❤️ Health" value={t.health} color={healthColor(t.health)} />
        <Bar label="🍖 Hunger" value={t.hunger} color={t.hunger >= 70 ? "#ef4444" : t.hunger >= 50 ? "#f97316" : "#a3a3a3"} />
      </div>
      <div className="flex flex-wrap gap-2 items-center text-sm">
        {t.inventory.length === 0 ? (
          <span className="text-gray-500">Empty-handed.</span>
        ) : (
          t.inventory.map((item, i) => (
            <span key={i} className="px-2 py-1 rounded-lg bg-black border border-zinc-800">
              {ITEMS[item].emoji} {ITEMS[item].name}
            </span>
          ))
        )}
        {ally && (
          <span className="px-2 py-1 rounded-lg bg-emerald-950 border border-emerald-800 text-emerald-300">
            🤝 Ally: {ally.name} (D{ally.district})
          </span>
        )}
      </div>
      <p className="text-xs text-gray-500">
        💪 {t.strength} · ⚡ {t.speed} · 🌿 {t.survival} · skill: {t.skill}
      </p>
    </Panel>
  );
}

// --------------------------------------------------------------- the scene

function SceneCard({ room, me, paused, onAttack }: {
  room: ReadyRoom; me: Tribute; paused: boolean; onAttack: (id: string) => Promise<string | null>;
}) {
  const { game, fights } = room;
  const busyIds = useMemo(
    () => new Set(fights.filter((f) => f.status === "pending").flatMap((f) => [f.a_id, f.b_id])),
    [fights],
  );
  return (
    <div className="flex flex-col gap-2 animate-[fade-up_0.4s_ease-out]">
      <ExploreMap
        game={game} me={me} tributes={room.tributes} paused={paused} busyIds={busyIds}
        serverOffset={room.serverOffset} onAttack={onAttack}
      />
      <p className="text-xs text-gray-500">
        The arena never stops: day turns to night on its own. Grab loot, eat (careful, some food is poisoned), stay out
        of the fire, and hit anyone you want to fight. The fallen are shown at the end of every night.
      </p>
    </div>
  );
}

// The sky at the end of every night: everyone who fell that day.
function FallenAlert({ event, byId, onClose }: { event: GameEvent; byId: Map<string, Tribute>; onClose: () => void }) {
  useEffect(() => {
    const id = setTimeout(onClose, 15000);
    return () => clearTimeout(id);
  }, [onClose]);
  const fallen = event.tribute_ids.map((id) => byId.get(id)).filter((t): t is Tribute => !!t);
  return (
    <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-4" onClick={onClose}>
      <div className="max-w-lg w-full bg-gradient-to-b from-indigo-950 to-black border-2 border-indigo-700 rounded-2xl p-6 text-center flex flex-col items-center gap-4 animate-[pop_0.4s_ease-out]">
        <p className="text-xs uppercase tracking-[0.3em] text-indigo-300">Night {event.day - 1} is over</p>
        <h2 className="text-3xl font-black">{fallen.length ? "The Fallen" : "No one fell"}</h2>
        {fallen.length ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-3 w-full max-h-[50vh] overflow-y-auto">
            {fallen.map((t) => (
              <div key={t.id} className="flex flex-col items-center gap-1">
                <Avatar t={t} size={52} dim />
                <b className="text-sm leading-tight">{t.name}</b>
                <span className="text-xs text-gray-400">District {t.district}</span>
                <span className="text-[11px] text-red-300/80 leading-tight">{t.killed_by}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-gray-300">The sky stays dark. Everyone survived the day.</p>
        )}
        <p className="text-xs text-gray-500">Tap to keep playing</p>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ fights

// Both fighters as they were when the fight began, carrying what they've
// picked up on the map so far this round (the server works that out, so
// every browser in the fight agrees). Frozen once loaded: loot changes hands after.
function useFightSetups(fight: Fight, a: Tribute | undefined, b: Tribute | undefined) {
  const [setups, setSetups] = useState<readonly [FighterSetup, FighterSetup] | null>(null);
  useEffect(() => {
    if (!a || !b || setups) return;
    let done = false;
    type Gear = { inventory: Tribute["inventory"]; held: Tribute["inventory"][number] | null };
    const build = (gear?: Record<string, Gear>) => {
      if (done) return;
      done = true;
      const setup = (t: Tribute) => {
        const g = gear?.[t.id];
        return g ? fighterSetup({ ...t, inventory: g.inventory }, g.held) : fighterSetup(t);
      };
      setSetups([
        { ...setup(a), hp: fight.a_start_hp },
        { ...setup(b), hp: fight.b_start_hp },
      ] as const);
    };
    // Don't hold the fight up for long if the server is slow.
    const fallback = setTimeout(() => build(), 6000);
    // Send your latest map progress first, so a weapon you just grabbed counts.
    flushExplore()
      .then(() => fightLoadout(fight.id))
      .then((r) => build(r.ok ? r.gear : undefined))
      .catch(() => build());
    return () => clearTimeout(fallback);
    // Load once per fight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fight.id, !!a, !!b]);
  return setups;
}

function FightPrompt({
  fight, me, byId, phase, open, onOpen, onClose,
}: {
  fight: Fight; me: Tribute; byId: Map<string, Tribute>; phase: string;
  open: boolean; onOpen: () => void; onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const side: 0 | 1 = fight.a_id === me.id ? 0 : 1;
  const opp = byId.get(side === 0 ? fight.b_id : fight.a_id);
  const a = byId.get(fight.a_id);
  const b = byId.get(fight.b_id);
  const setups = useFightSetups(fight, a, b);
  if (!opp || !a || !b) return null;
  const mode = opp.is_bot ? "bot" : "pvp";

  if (open && setups) {
    const [setupA, setupB] = setups;
    return (
      <>
        <FightArena
          mode={mode}
          fightId={fight.id}
          me={side}
          a={setupA}
          b={setupB}
          seed={fight.seed}
          backdrop={phase === "night" ? "night" : phase === "bloodbath" ? "bloodbath" : "day"}
          opponentBoldness={opp.personality ? BOLDNESS[opp.personality] : 0.7}
          onResult={async (r) => {
            try {
              const res = await reportFight(fight.id, r);
              if (!res.ok) setError(res.error);
            } catch {
              setError("Couldn't report the fight result. The host can settle it.");
            }
          }}
          onClose={onClose}
        />
        {error && <p className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] bg-red-900 px-4 py-2 rounded">{error}</p>}
      </>
    );
  }

  return (
    <div className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-zinc-950 border-2 border-red-700 rounded-2xl p-6 text-center flex flex-col items-center gap-4 animate-[pop_0.4s_ease-out]">
        <p className="text-sm uppercase tracking-widest text-red-400">Encounter</p>
        <div className="flex items-center gap-6">
          <Avatar t={me} size={60} />
          <span className="text-3xl font-black text-red-500">VS</span>
          <Avatar t={opp} size={60} />
        </div>
        <p className="text-xl">
          <b>{opp.name}</b> from District {opp.district} {opp.is_bot ? "" : "(a real player!) "}has found you.
        </p>
        <p className="text-sm text-gray-400">
          {setups ? (
            <>
              You: {side === 0 ? fight.a_start_hp : fight.b_start_hp} HP with {WEAPONS[setups[side].weapon].name.toLowerCase()} ·{" "}
              Them: {WEAPONS[setups[1 - side].weapon].name.toLowerCase()}
            </>
          ) : (
            "Checking what you're both carrying…"
          )}
        </p>
        <Button onClick={onOpen} disabled={!setups} className="text-lg px-8 py-3">⚔️ Fight!</Button>
        <p className="text-xs text-gray-500">If you don&apos;t fight, the host can let the computer decide.</p>
      </div>
    </div>
  );
}

function WatchFight({
  fight, byId, phase, onClose,
}: {
  fight: Fight; byId: Map<string, Tribute>; phase: string; onClose: () => void;
}) {
  const a = byId.get(fight.a_id);
  const b = byId.get(fight.b_id);
  // Same frozen setups the fighters themselves use.
  const setups = useFightSetups(fight, a, b);
  if (!setups) return null;
  return (
    <FightArena
      mode="watch"
      fightId={fight.id}
      me={0}
      a={setups[0]}
      b={setups[1]}
      seed={fight.seed}
      backdrop={phase === "night" ? "night" : phase === "bloodbath" ? "bloodbath" : "day"}
      over={fight.status !== "pending"}
      onClose={onClose}
    />
  );
}

function FightsUnderway({
  fights, byId, onWatch,
}: {
  fights: Fight[]; byId: Map<string, Tribute>; onWatch?: (id: string) => void;
}) {
  const pending = fights.filter((f) => f.status === "pending");
  if (!pending.length) return null;
  return (
    <Panel className="flex flex-col gap-2">
      <h3 className="font-semibold text-red-400">⚔️ Fights underway</h3>
      {pending.map((f) => (
        <div key={f.id} className="flex items-center gap-2 text-sm">
          <span>{byId.get(f.a_id)?.name}</span>
          <span className="text-gray-500">vs</span>
          <span>{byId.get(f.b_id)?.name}</span>
          {onWatch ? (
            <button
              onClick={() => onWatch(f.id)}
              className="ml-auto px-3 py-1 rounded-lg border border-red-800 text-red-300 hover:border-red-500 hover:text-red-200 text-xs font-semibold"
            >
              👁️ Watch
            </button>
          ) : (
            <span className="ml-auto text-xs text-gray-500 animate-pulse">fighting…</span>
          )}
        </div>
      ))}
    </Panel>
  );
}

// -------------------------------------------------------------------- feed

const ICON: Record<GameEvent["kind"], string> = {
  death: "💀", fight: "⚔️", alliance: "🤝", arena: "🔥", cannon: "💥", story: "📜", reaping: "🎟️",
};

function EventFeed({ events }: { events: GameEvent[] }) {
  const groups = useMemo(() => {
    const out: { key: string; label: string; items: GameEvent[] }[] = [];
    for (const e of [...events].reverse()) {
      const key = `${e.day}:${e.phase}`;
      let g = out.find((x) => x.key === key);
      if (!g) {
        g = { key, label: e.phase === "reaping" ? "The Reaping" : phaseLabel(e.phase as "day", e.day), items: [] };
        out.push(g);
      }
      g.items.push(e);
    }
    return out;
  }, [events]);

  return (
    <Panel className="flex flex-col gap-3 max-h-[70vh] overflow-y-auto">
      <h3 className="font-semibold">📢 The Arena Feed</h3>
      {groups.map((g) => (
        <div key={g.key}>
          <p className="text-xs uppercase tracking-widest text-gray-500 mb-1.5">{g.label}</p>
          <ul className="space-y-1.5">
            {g.items.map((e) => (
              <li
                key={e.id}
                className={`text-sm leading-snug animate-[fade-up_0.4s_ease-out] ${
                  e.kind === "death" ? "text-red-200" : e.kind === "cannon" ? "text-amber-200 font-semibold" : e.kind === "arena" ? "text-orange-200" : "text-gray-300"
                }`}
              >
                <span className="mr-1">{ICON[e.kind]}</span>
                {e.text}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Panel>
  );
}

// ------------------------------------------------------------------- board

function TributeBoard({ tributes, userId }: { tributes: Tribute[]; userId: string }) {
  const me = tributes.find((t) => t.user_id === userId);
  return (
    <section>
      <h2 className="text-xl font-semibold mb-3">The Tributes</h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-2">
        {DISTRICTS.flatMap((d) => tributes.filter((t) => t.district === d)).map((t) => {
          const isMe = t.user_id === userId;
          const isAlly = me?.ally_id === t.id;
          return (
            <div
              key={t.id}
              className={`flex items-center gap-2 rounded-lg p-2 border ${
                isMe ? "border-amber-600 bg-amber-950/20" : isAlly ? "border-emerald-700 bg-emerald-950/20" : "border-zinc-800 bg-zinc-950"
              } ${t.alive ? "" : "opacity-50"}`}
            >
              <Avatar t={t} size={32} dim={!t.alive} />
              <div className="min-w-0 flex-1">
                <div className={`text-sm truncate ${t.alive ? "" : "line-through"}`}>
                  {t.name}{!t.is_bot && !isMe && <span className="text-gray-500"> 🧑</span>}
                </div>
                <div className="text-xs text-gray-500 truncate">
                  {t.alive ? (
                    <>{t.kills > 0 ? `⚔️ ${t.kills} · ` : ""}{isMe || isAlly ? `❤️ ${t.health}` : "alive"}</>
                  ) : (
                    <>† day {t.died_day} · {t.killed_by}</>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// -------------------------------------------------------------------- host

function HostBar({ room }: { room: ReadyRoom }) {
  const { game, fights } = room;
  const { busy, error, run } = useAction();
  const pending = fights.filter((f) => f.status === "pending");
  return (
    <div className="fixed bottom-0 inset-x-0 z-30 bg-zinc-950/95 border-t border-zinc-800 backdrop-blur">
      <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3">
        <span className="text-xs uppercase tracking-widest text-amber-500 font-bold">Host</span>
        <span className="text-sm text-gray-300">
          The arena runs by itself. {pending.length ? `${pending.length} fight${pending.length === 1 ? "" : "s"} in progress.` : ""}
        </span>
        <Button
          variant="ghost"
          disabled={busy}
          className="ml-auto"
          onClick={() => {
            if (confirm(`End ${phaseLabel(game.phase, game.day)} now? Unfinished fights are settled by the computer.`)) {
              void run(() => arenaTick(game.id, true));
            }
          }}
        >
          Skip to {game.phase === "night" ? `Day ${game.day + 1}` : `Night ${game.day}`} →
        </Button>
        {error && <p className="w-full text-red-400 text-sm">{error}</p>}
      </div>
    </div>
  );
}
