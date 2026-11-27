"use client";

import { useEffect, useRef, useState } from "react";
import type * as PhaserType from "phaser";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { createRng } from "@/lib/engine/rng";
import { createFightAI } from "@/lib/fight/ai";
import { aiLevel } from "@/lib/fight/headless";
import {
  applySnapshot, createFight, snapshot, WEAPONS,
  type FighterSetup, type FightInput, type FightResult, type SimEvent, type Snapshot,
} from "@/lib/fight/sim";
import { InputSource, KEYMAP, PRESS_KEYS, packHeld, unpackHeld } from "./input";
import { createFightScene, VIEW_H, VIEW_W, type Backdrop, type FightController } from "./scene";

type Props = {
  mode: "practice" | "bot" | "pvp";
  fightId?: string;
  me: 0 | 1;
  a: FighterSetup;
  b: FighterSetup;
  seed: number;
  backdrop: Backdrop;
  opponentBoldness?: number;
  practiceLevel?: number;
  onResult?: (result: FightResult) => void;
  onClose: () => void;
};

type Stage = "loading" | "waiting" | "fighting" | "done";
type RemoteScene = { remoteEvents(events: SimEvent[]): void };

export default function FightArena(props: Props) {
  const { mode, fightId, me, a, b, seed, backdrop, onResult, onClose } = props;
  const authority = mode !== "pvp" || me === 0;
  const holder = useRef<HTMLDivElement>(null);
  const ctlRef = useRef<FightController | null>(null);
  const [stage, setStage] = useState<Stage>(mode === "pvp" ? "waiting" : "loading");
  const [result, setResult] = useState<FightResult | null>(null);
  const [ghostReady, setGhostReady] = useState(false);
  // Any touchscreen gets on-screen buttons (phones, tablets, touch laptops).
  const [touch] = useState(
    () => typeof window !== "undefined" && (window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0),
  );
  const startGhostRef = useRef<() => void>(() => {});
  const sceneRef = useRef<RemoteScene | null>(null);
  const resultSent = useRef(false);
  const onResultRef = useRef(onResult);
  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);

  useEffect(() => {
    let game: PhaserType.Game | null = null;
    let channel: RealtimeChannel | null = null;
    let inputTimer: ReturnType<typeof setInterval> | null = null;
    let ghostTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const supabase = createClient();
    const rng = createRng(seed);
    const opp = (1 - me) as 0 | 1;
    const oppSetup = opp === 0 ? a : b;

    const state = createFight(a, b);
    const ctl: FightController = {
      state,
      view: authority ? state : createFight(a, b),
      me,
      authority,
      running: false,
      countdownAt: null,
      local: new InputSource(),
      remote: new InputSource(),
      ai: null,
      backdrop,
    };
    ctlRef.current = ctl;

    const begin = () => {
      if (ctl.countdownAt === null) ctl.countdownAt = performance.now();
      setStage("fighting");
    };

    ctl.onEnd = () => {
      const r = ctl.view.result;
      setResult(r);
      setStage("done");
      if (r && authority && !resultSent.current) {
        resultSent.current = true;
        onResultRef.current?.(r);
      }
    };

    if (mode === "practice") {
      ctl.ai = createFightAI(rng, opp, props.practiceLevel ?? 0.3, 1);
    } else if (mode === "bot") {
      ctl.ai = createFightAI(rng, opp, aiLevel(oppSetup), props.opponentBoldness ?? 0.7);
    }

    // ---- networking for player-vs-player
    if (mode === "pvp" && fightId) {
      channel = supabase.channel(`fight:${fightId}`, {
        config: { broadcast: { self: false }, presence: { key: String(me) } },
      });
      const lastCounters: Record<string, number> = { jump: 0, light: 0, heavy: 0, dodge: 0 };
      channel
        .on("broadcast", { event: "snap" }, ({ payload }) => {
          if (authority) return;
          const snap = payload as Snapshot;
          applySnapshot(ctl.state, snap);
          if (ctl.countdownAt === null) ctl.countdownAt = performance.now() - 3000;
          ctl.running = true;
          setStage((s) => (s === "done" ? s : "fighting"));
          (sceneRef.current as RemoteScene | null)?.remoteEvents(snap.e);
        })
        .on("broadcast", { event: "start" }, () => {
          if (!authority) begin();
        })
        .on("broadcast", { event: "input" }, ({ payload }) => {
          if (!authority) return;
          ctl.remote.held = unpackHeld(payload.h as number);
          for (const k of PRESS_KEYS) {
            const c = (payload.c as Record<string, number>)[k] ?? 0;
            if (c > lastCounters[k]) ctl.remote.press(k);
            lastCounters[k] = c;
          }
        })
        .on("presence", { event: "sync" }, () => {
          const present = channel!.presenceState();
          if (authority && present[String(opp)]) {
            begin();
            channel!.send({ type: "broadcast", event: "start", payload: {} });
          }
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") void channel!.track({ side: me });
        });

      if (authority) {
        ctl.onSnapshotDue = (events) => {
          channel!.send({ type: "broadcast", event: "snap", payload: { ...snapshot(ctl.state), e: events } });
        };
        ghostTimer = setTimeout(() => setGhostReady(true), 20000);
        startGhostRef.current = () => {
          ctl.ai = createFightAI(rng, opp, aiLevel(oppSetup), 0.7);
          begin();
        };
      } else {
        const sendInput = () =>
          channel!.send({
            type: "broadcast", event: "input",
            payload: { h: packHeld(ctl.local.held), c: ctl.local.counters },
          });
        inputTimer = setInterval(sendInput, 150);
        ctl.local.onChange = sendInput;
      }
    }

    // ---- start Phaser
    (async () => {
      const Phaser = await import("phaser");
      if (cancelled || !holder.current) return;
      const Scene = createFightScene(Phaser, ctl);
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: holder.current,
        width: VIEW_W,
        height: VIEW_H,
        backgroundColor: "#000000",
        scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
        scene: [Scene],
        audio: { noAudio: true },
        banner: false,
      });
      game.events.once("ready", () => {
        sceneRef.current = game!.scene.getScene("fight") as unknown as RemoteScene;
      });
      if (mode !== "pvp") begin();
    })();

    // ---- keyboard
    const onKey = (down: boolean) => (e: KeyboardEvent) => {
      const key = KEYMAP[e.code];
      if (!key) return;
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      e.preventDefault();
      if (e.repeat) return;
      ctl.local.set(key, down);
    };
    const keyDown = onKey(true);
    const keyUp = onKey(false);
    const blur = () => ctl.local.reset();
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", blur);

    return () => {
      cancelled = true;
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", blur);
      if (inputTimer) clearInterval(inputTimer);
      if (ghostTimer) clearTimeout(ghostTimer);
      if (channel) void supabase.removeChannel(channel);
      game?.destroy(true);
      ctlRef.current = null;
    };
    // The fight is set up once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setKey = (key: keyof FightInput, down: boolean) => ctlRef.current?.local.set(key, down);
  const meSetup = me === 0 ? a : b;
  const them = me === 0 ? b : a;

  let verdict = "";
  if (result) {
    if (result.reason === "ko") verdict = result.winner === me ? "Victory" : "You have fallen";
    else if (result.reason === "fled") verdict = result.fled === me ? "You escaped" : `${them.name} escaped`;
    else verdict = "You both survive";
  }

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center p-2 sm:p-4 gap-3 touch-manipulation">
      {/* touch-manipulation stops double-tap zoom while mashing buttons */}
      <div className="w-full max-w-5xl flex items-center justify-between text-sm text-gray-300 px-1">
        <span>
          <b className="text-amber-400">{meSetup.name}</b> ({WEAPONS[meSetup.weapon].name}) vs{" "}
          <b>{them.name}</b> ({WEAPONS[them.weapon].name})
        </span>
        {mode === "practice" && (
          <button onClick={onClose} className="px-3 py-1 border border-zinc-600 rounded hover:border-amber-500">
            Leave practice
          </button>
        )}
      </div>

      <div
        className="relative max-w-5xl aspect-video bg-zinc-900 rounded-lg overflow-hidden border border-zinc-800"
        // Fit the screen in both directions (phones held sideways included).
        style={{ width: `min(100%, calc((100dvh - ${touch ? "13rem" : "6rem"}) * 16 / 9))` }}
      >
        <div ref={holder} className="absolute inset-0" />

        {stage === "waiting" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/70 text-center p-4">
            <p className="text-2xl font-bold text-amber-400 animate-pulse">
              Waiting for {them.name} to enter the fight…
            </p>
            <p className="text-gray-400 text-sm">They need to have the game open. The fight starts the moment they arrive.</p>
            {authority && ghostReady && (
              <button
                onClick={() => startGhostRef.current()}
                className="px-5 py-2 bg-amber-600 hover:bg-amber-500 rounded font-semibold"
              >
                Fight their ghost (the computer controls them)
              </button>
            )}
          </div>
        )}

        {stage === "done" && result && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/75 text-center p-4">
            <p className={`text-4xl sm:text-5xl font-black ${verdict === "You have fallen" ? "text-red-500" : "text-amber-400"}`}>
              {verdict}
            </p>
            <button onClick={onClose} className="px-6 py-3 bg-amber-600 hover:bg-amber-500 rounded font-semibold">
              {mode === "practice" ? "Back to training" : "Continue"}
            </button>
          </div>
        )}
      </div>

      {/* Touch controls: below the fight when upright, floating over it when sideways. */}
      {touch && (
        <div className="w-full max-w-5xl flex justify-between items-end gap-3 select-none touch-none px-1 landscape:fixed landscape:inset-x-4 landscape:bottom-4 landscape:w-auto landscape:max-w-none landscape:z-[55] landscape:pointer-events-none">
          <div className="grid grid-cols-2 gap-2 landscape:pointer-events-auto landscape:opacity-80">
            <PadButton label="⤒" className="col-span-2 justify-self-center" onPress={(d) => setKey("jump", d)} />
            <PadButton label="◀" onPress={(d) => setKey("left", d)} />
            <PadButton label="▶" onPress={(d) => setKey("right", d)} />
          </div>
          <div className="grid grid-cols-2 gap-2 landscape:pointer-events-auto landscape:opacity-80">
            <PadButton label="Dodge" small onPress={(d) => setKey("dodge", d)} />
            <PadButton label="Block" small onPress={(d) => setKey("block", d)} />
            <PadButton label="Hit" accent onPress={(d) => setKey("light", d)} />
            <PadButton label="Heavy" accent small onPress={(d) => setKey("heavy", d)} />
          </div>
        </div>
      )}
      {!touch && (
        <p className="text-xs text-gray-500 text-center">
          Move <Kbd>A</Kbd><Kbd>D</Kbd> · Jump <Kbd>W</Kbd> · Hit <Kbd>J</Kbd> · Heavy <Kbd>K</Kbd> · Block (hold) <Kbd>L</Kbd> ·
          Dodge <Kbd>Shift</Kbd> · Escape: hold against the edge of the arena
        </p>
      )}
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="px-1.5 py-0.5 mx-0.5 rounded bg-zinc-800 border border-zinc-700 text-gray-300">{children}</kbd>;
}

function PadButton({
  label, onPress, accent, small, className = "",
}: { label: string; onPress: (down: boolean) => void; accent?: boolean; small?: boolean; className?: string }) {
  return (
    <button
      onPointerDown={(e) => {
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        onPress(true);
      }}
      onPointerUp={() => onPress(false)}
      onPointerCancel={() => onPress(false)}
      onContextMenu={(e) => e.preventDefault()}
      className={`${className} ${small ? "text-xs" : "text-xl"} w-14 h-14 rounded-full font-bold active:scale-95 ${
        accent ? "bg-amber-600 active:bg-amber-500" : "bg-zinc-800 active:bg-zinc-700 border border-zinc-600"
      }`}
    >
      {label}
    </button>
  );
}
