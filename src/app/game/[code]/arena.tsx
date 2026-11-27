"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { forceResolveFights, nextRound, reportFight, resolveRound } from "@/lib/server/actions";
import { fighterSetup } from "@/lib/engine/engine";
import { isMuted, setMuted, sfx } from "@/lib/sfx";
import {
  DISTRICTS, ITEMS, ZONES, fightingWeapon, phaseLabel,
  type Fight, type GameEvent, type Personality, type Tribute, type Zone,
} from "@/lib/game";
import { Avatar, Bar, Button, Panel, healthColor, useAction } from "@/components/ui";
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

  // Cannon fire when someone dies.
  const seen = useRef<number | null>(null);
  useEffect(() => {
    const maxId = events.reduce((m, e) => Math.max(m, e.id), 0);
    if (seen.current !== null) {
      const fresh = events.filter((e) => e.id > seen.current! && e.kind === "death");
      if (fresh.length) sfx.cannon();
    }
    seen.current = maxId;
  }, [events]);

  const myFight = me
    ? fights.find((f) => f.status === "pending" && (f.a_id === me.id || f.b_id === me.id)) ?? null
    : null;
  // Keep a fight on screen after it's settled until the player closes it.
  const [opened, setOpened] = useState<string[]>([]);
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

  return (
    <main className={`min-h-screen bg-gradient-to-b ${style.bg} via-black to-black text-white px-3 sm:px-4 py-5 pb-28`}>
      <div className="max-w-6xl mx-auto flex flex-col gap-5">
        <TopBar room={room} living={living.length} />

        <div className="grid lg:grid-cols-[1fr_22rem] gap-5 items-start">
          <div className="flex flex-col gap-5 min-w-0">
            {me ? <MyTribute t={me} ally={me.ally_id ? byId.get(me.ally_id) ?? null : null} total={tributes.length} /> : (
              <Panel><p className="text-gray-300">👁️ You&apos;re watching these Games as a spectator.</p></Panel>
            )}
            {me?.alive && <SceneCard room={room} me={me} myFight={myFight} />}
            {game.phase_state === "fighting" && <FightsUnderway fights={fights} byId={byId} onWatch={canWatch ? setWatchingId : undefined} />}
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
            {game.mode === "quell" ? "Quarter Quell" : "The Games"} · {game.code}
          </p>
          <h1 className={`text-3xl sm:text-4xl font-black ${style.accent}`}>{phaseLabel(game.phase, game.day)}</h1>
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

function SceneCard({ room, me, myFight }: { room: ReadyRoom; me: Tribute; myFight: Fight | null }) {
  const { game } = room;

  if (game.phase_state === "resolving") {
    return (
      <Panel className="text-center py-10">
        <p className="text-xl text-gray-300 animate-pulse">The Gamemakers are watching…</p>
      </Panel>
    );
  }

  if (game.phase_state !== "choosing") {
    return (
      <Panel className="flex flex-col gap-3 animate-[fade-up_0.4s_ease-out]">
        <h3 className="text-xs uppercase tracking-widest text-gray-500">What happened</h3>
        <p className="text-lg leading-relaxed">{me.last_outcome ?? "You survived another stretch in the arena."}</p>
        {myFight ? (
          <p className="text-amber-400 font-semibold">⚔️ You&apos;re in a fight!</p>
        ) : (
          <p className="text-sm text-gray-500">
            {game.phase_state === "fighting" ? "Other tributes are fighting. Waiting for them to finish…" : "Waiting for the host to continue…"}
          </p>
        )}
      </Panel>
    );
  }

  return (
    <div className="flex flex-col gap-2 animate-[fade-up_0.4s_ease-out]">
      {me.last_outcome && game.phase !== "bloodbath" && (
        <p className="text-xs text-gray-500 border-l-2 border-zinc-700 pl-3">Last time: {me.last_outcome}</p>
      )}
      <ExploreMap game={game} me={me} tributes={room.tributes} />
      <p className="text-xs text-gray-500">
        Explore until the host ends the round. Grab loot, eat, stay out of the fire, and attack anyone you want to fight.
        Tap <b>I&apos;m done</b> when you&apos;re ready.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ fights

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
  // Freeze both fighters as they were when the fight began (loot changes hands after).
  const [setups] = useState(() =>
    a && b ? [{ ...fighterSetup(a), hp: fight.a_start_hp }, { ...fighterSetup(b), hp: fight.b_start_hp }] as const : null,
  );
  if (!opp || !a || !b || !setups) return null;
  const [setupA, setupB] = setups;
  const mode = opp.is_bot ? "bot" : "pvp";

  if (open) {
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
          You: {side === 0 ? fight.a_start_hp : fight.b_start_hp} HP with {ITEMS[fightingWeapon(me)].name.toLowerCase()} ·{" "}
          Them: {ITEMS[fightingWeapon(opp)].name.toLowerCase()}
        </p>
        <Button onClick={onOpen} className="text-lg px-8 py-3">⚔️ Fight!</Button>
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
  const [setups] = useState(() =>
    a && b ? [{ ...fighterSetup(a), hp: fight.a_start_hp }, { ...fighterSetup(b), hp: fight.b_start_hp }] as const : null,
  );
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
  const { game, tributes, fights } = room;
  const { busy, error, run } = useAction();
  const [autoplay, setAutoplay] = useState(false);
  const livingHumans = tributes.filter((t) => t.alive && !t.is_bot);
  const chosen = livingHumans.filter((t) => t.has_chosen).length;
  const pending = fights.filter((f) => f.status === "pending");
  const allChosen = chosen === livingHumans.length;

  const nextLabel =
    game.phase === "night" ? `Continue to Day ${game.day + 1}` : `Continue to Night ${game.day}`;

  // Auto-play: great for all-bot games or keeping things moving.
  const stateKey = `${game.day}:${game.phase}:${game.phase_state}:${allChosen}:${pending.length}`;
  const humanFights = pending.some((f) => !tributes.find((t) => t.id === f.a_id)?.is_bot);
  useEffect(() => {
    if (!autoplay || busy) return;
    // Give players time to explore (90s) and to fight (90s) before the computer steps in.
    const delay =
      game.phase_state === "recap" ? 5000
        : game.phase_state === "choosing" ? (allChosen ? 2500 : 90000)
        : game.phase_state === "fighting" ? (humanFights ? 90000 : 2500)
        : null;
    if (delay === null) return;
    const id = setTimeout(() => {
      if (game.phase_state === "choosing") void run(() => resolveRound(game.id));
      else if (game.phase_state === "recap") void run(() => nextRound(game.id));
      else if (game.phase_state === "fighting") void run(() => forceResolveFights(game.id));
    }, delay);
    return () => clearTimeout(id);
    // stateKey captures everything that matters for when to act.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoplay, stateKey, busy]);

  return (
    <div className="fixed bottom-0 inset-x-0 z-30 bg-zinc-950/95 border-t border-zinc-800 backdrop-blur">
      <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3">
        <span className="text-xs uppercase tracking-widest text-amber-500 font-bold">Host</span>
        {game.phase_state === "choosing" && (
          <>
            <span className="text-sm text-gray-300">
              {livingHumans.length ? `${chosen}/${livingHumans.length} players are ready` : "Only bots left"}
            </span>
            <Button disabled={busy} onClick={() => run(() => resolveRound(game.id))} className={allChosen ? "" : "opacity-80"}>
              End {phaseLabel(game.phase, game.day)}
            </Button>
          </>
        )}
        {game.phase_state === "resolving" && <span className="text-sm text-gray-400 animate-pulse">Resolving…</span>}
        {game.phase_state === "fighting" && (
          <>
            <span className="text-sm text-gray-300">{pending.length} fight{pending.length === 1 ? "" : "s"} in progress</span>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (confirm("Let the computer finish every fight that's still going?")) void run(() => forceResolveFights(game.id));
              }}
            >
              Auto-resolve fights
            </Button>
          </>
        )}
        {game.phase_state === "recap" && (
          <Button disabled={busy} onClick={() => run(() => nextRound(game.id))}>{nextLabel} →</Button>
        )}
        <label
          className="flex items-center gap-2 text-sm text-gray-400 ml-auto cursor-pointer"
          title="Moves the game along by itself: gives players up to 90s in the arena and 90s for fights."
        >
          <input type="checkbox" checked={autoplay} onChange={(e) => setAutoplay(e.target.checked)} className="accent-amber-500" />
          Auto-play
        </label>
        {error && <p className="w-full text-red-400 text-sm">{error}</p>}
      </div>
    </div>
  );
}
