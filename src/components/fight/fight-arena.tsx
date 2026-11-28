"use client";

import { useEffect, useRef, useState } from "react";
import type * as PhaserType from "phaser";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { createRng } from "@/lib/engine/rng";
import { createFightAI } from "@/lib/fight/ai";
import { aiLevel } from "@/lib/fight/headless";
import {
  applySnapshot, carriedWeapons, createFight, snapshot, WEAPONS,
  type ButtonKey, type FighterSetup, type FightResult, type SimEvent, type Snapshot,
} from "@/lib/fight/sim";
import { InputSource, KEYMAP, PRESS_KEYS, packHeld, unpackHeld } from "./input";
import { ITEMS, type WeaponId } from "@/lib/game";
import { Icon } from "@/components/icons";
import { ActionPad, InventoryBar, Joystick, LandscapeGate, useIsTouch } from "@/components/controls/touch-controls";
import { createFightScene, VIEW_H, VIEW_W, type Backdrop, type FightController } from "./scene";
import { Fight3D } from "./fight-3d";

type Props = {
  mode: "practice" | "bot" | "pvp" | "watch";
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
  /** Spectators: the fight was settled (e.g. by the host) before any of it streamed in. */
  over?: boolean;
};

type Stage = "loading" | "waiting" | "fighting" | "done";
type RemoteScene = { remoteEvents(events: SimEvent[]): void };

export default function FightArena(props: Props) {
  const { mode, fightId, me, a, b, seed, backdrop, onResult, onClose } = props;
  const watching = mode === "watch";
  // Whoever runs the simulation: you in practice/bot fights, side 0 in PvP, never a spectator.
  const authority = watching ? false : mode !== "pvp" || me === 0;
  const holder = useRef<HTMLDivElement>(null);
  const canvas3d = useRef<HTMLCanvasElement>(null);
  const ctlRef = useRef<FightController | null>(null);
  const [stage, setStage] = useState<Stage>(mode === "pvp" || watching ? "waiting" : "loading");
  const [result, setResult] = useState<FightResult | null>(null);
  const [ghostReady, setGhostReady] = useState(false);
  const touch = useIsTouch();
  const [weapon, setWeapon] = useState<WeaponId>((me === 0 ? a : b).weapon);
  const pickSlotRef = useRef<(i: number) => void>(() => {});
  const [arms, setArms] = useState<string | null>(null);
  // Mirror what the fight says you're holding (throwing changes it).
  useEffect(() => {
    const id = setInterval(() => {
      const f = ctlRef.current?.view.f[me];
      if (!f) return;
      setWeapon(f.weapon);
      setArms(f.arms.join(","));
    }, 120);
    return () => clearInterval(id);
  }, [me]);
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
      spectator: watching,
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

    // ---- networking: PvP sync, plus a live feed for spectators of any arena fight
    if (fightId && mode !== "practice") {
      channel = supabase.channel(`fight:${fightId}`, {
        // Spectators get their own presence key so they never count as the opponent arriving.
        config: { broadcast: { self: false }, presence: { key: watching ? `watch-${Math.random()}` : String(me) } },
      });
      const lastCounters: Record<string, number> = { jump: 0, light: 0, heavy: 0, dodge: 0, throw: 0 };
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
          if (mode === "pvp" && authority && present[String(opp)]) {
            begin();
            channel!.send({ type: "broadcast", event: "start", payload: {} });
          }
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED" && mode === "pvp") void channel!.track({ side: me });
        });

      if (authority) {
        ctl.onSnapshotDue = (events) => {
          channel!.send({ type: "broadcast", event: "snap", payload: { ...snapshot(ctl.state), e: events } });
        };
      }
      if (authority && mode === "pvp") {
        ghostTimer = setTimeout(() => setGhostReady(true), 20000);
        startGhostRef.current = () => {
          ctl.ai = createFightAI(rng, opp, aiLevel(oppSetup), 0.7);
          begin();
        };
      } else if (mode === "pvp") {
        const sendInput = () =>
          channel!.send({
            type: "broadcast", event: "input",
            payload: { h: packHeld(ctl.local.held), c: ctl.local.counters },
          });
        inputTimer = setInterval(sendInput, 150);
        ctl.local.onChange = sendInput;
      }
    }

    // ---- 3D arena and fighters underneath Phaser
    let three: Fight3D | null = null;
    let raf = 0;
    let ro: ResizeObserver | null = null;
    if (canvas3d.current) {
      const cv = canvas3d.current;
      three = new Fight3D(cv, backdrop, [a.color, b.color]);
      const fit = () => {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const r = cv.getBoundingClientRect();
        three!.resize(Math.round(r.width * dpr), Math.round(r.height * dpr));
      };
      fit();
      ro = new ResizeObserver(fit);
      ro.observe(cv);
      let last = performance.now();
      const loop = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        three!.render(ctl.view, dt);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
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
        transparent: true,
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
      if (watching) return;
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      // 1-6 pick a weapon from the inventory bar.
      const digit = /^Digit([1-6])$/.exec(e.code);
      if (digit && down) {
        pickSlotRef.current(Number(digit[1]) - 1);
        return;
      }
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
      cancelAnimationFrame(raf);
      ro?.disconnect();
      three?.dispose();
      ctlRef.current = null;
    };
    // The fight is set up once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setKey = (key: ButtonKey, down: boolean) => ctlRef.current?.local.set(key, down);
  const meSetup = me === 0 ? a : b;
  // The weapons you carry, plus bare hands, as inventory slots.
  const carried: WeaponId[] = [...carriedWeapons(meSetup), "fists"];
  const pickSlot = (i: number) => {
    const w = carried[i];
    if (!w) return;
    setWeapon(w);
    ctlRef.current?.local.setSlot(i);
  };
  useEffect(() => {
    pickSlotRef.current = pickSlot;
  });
  const stick = useRef({ jumpArmed: true, blockTimer: null as ReturnType<typeof setTimeout> | null });
  const them = me === 0 ? b : a;

  let verdict = "";
  if (result && watching) {
    const names = [a.name, b.name];
    if (result.reason === "ko") verdict = `${names[result.winner!]} wins`;
    else if (result.reason === "fled") verdict = `${names[result.fled!]} escaped`;
    else verdict = "Both survive";
  } else if (result) {
    if (result.reason === "ko") verdict = result.winner === me ? "Victory" : "You have fallen";
    else if (result.reason === "fled") verdict = result.fled === me ? "You escaped" : `${them.name} escaped`;
    else verdict = "You both survive";
  }

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center p-2 sm:p-4 gap-3 touch-manipulation">
      {/* touch-manipulation stops double-tap zoom while mashing buttons */}
      <div className="w-full max-w-5xl flex items-center justify-between text-sm text-gray-300 px-1">
        {watching ? (
          <span>
            <span className="text-red-400 font-semibold">👁️ Watching</span> <b>{a.name}</b> ({WEAPONS[a.weapon].name}) vs{" "}
            <b>{b.name}</b> ({WEAPONS[b.weapon].name})
          </span>
        ) : (
        <span>
          <b className="text-amber-400">{meSetup.name}</b> ({WEAPONS[meSetup.weapon].name}) vs{" "}
          <b>{them.name}</b> ({WEAPONS[them.weapon].name})
        </span>
        )}
        {(mode === "practice" || watching) && (
          <button onClick={onClose} className="px-3 py-1 border border-zinc-600 rounded hover:border-amber-500">
            {watching ? "Stop watching" : "Leave practice"}
          </button>
        )}
      </div>

      <div
        className="relative max-w-5xl aspect-video bg-zinc-900 rounded-lg overflow-hidden border border-zinc-800"
        // Fit the screen in both directions (phones held sideways included).
        style={{ width: `min(100%, calc((100dvh - ${touch ? "3rem" : "9rem"}) * 16 / 9))` }}
      >
        <canvas ref={canvas3d} className="absolute inset-0 w-full h-full" />
        <div ref={holder} className="absolute inset-0" />

        {stage === "waiting" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/70 text-center p-4">
            {watching && props.over ? (
              <>
                <p className="text-2xl font-bold text-amber-400">This fight is over</p>
                <p className="text-gray-400 text-sm">Check the arena feed for how it ended.</p>
                <button onClick={onClose} className="px-6 py-3 bg-amber-600 hover:bg-amber-500 rounded font-semibold">
                  Back to the arena
                </button>
              </>
            ) : watching ? (
              <>
                <p className="text-2xl font-bold text-amber-400 animate-pulse">Waiting for the fight to begin…</p>
                <p className="text-gray-400 text-sm">You&apos;ll see it live as soon as the tributes start fighting.</p>
              </>
            ) : (
              <>
                <p className="text-2xl font-bold text-amber-400 animate-pulse">
                  Waiting for {them.name} to enter the fight…
                </p>
                <p className="text-gray-400 text-sm">They need to have the game open. The fight starts the moment they arrive.</p>
              </>
            )}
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
              {mode === "practice" ? "Back to training" : watching ? "Back to the arena" : "Continue"}
            </button>
          </div>
        )}
      </div>

      <LandscapeGate active={touch && !watching} />
      {/* Touch controls float over the whole screen, like a mobile game. */}
      {touch && !watching && stage !== "done" && (
        <div className="fixed inset-0 z-[55] pointer-events-none select-none">
          <Joystick
            onMove={(x, y, sprint) => {
              setKey("left", x < -0.3);
              setKey("right", x > 0.3);
              setKey("sprint", sprint);
              // Flick the stick up to jump.
              const up = y < -0.6;
              if (up && stick.current.jumpArmed) {
                stick.current.jumpArmed = false;
                setKey("jump", true);
              } else if (!up && !stick.current.jumpArmed) {
                stick.current.jumpArmed = true;
                setKey("jump", false);
              }
            }}
          />
          <ActionPad
            right={{ icon: <Icon name={weapon} size={28} />, label: weapon === "bow" ? "Shoot" : "Weapon", tone: "red", onPress: (d) => setKey("heavy", d) }}
            left={{ icon: <Icon name="hit" size={28} />, label: "Hit", tone: "gold", onPress: (d) => setKey("light", d) }}
            top={{ icon: <Icon name={weapon === "fists" ? "rock" : "throw"} size={22} />, label: "Throw", tone: "blue", onPress: (d) => setKey("throw", d) }}
            bottom={{
              icon: <Icon name="dodge" size={22} />, label: "Dodge", tone: "green",
              onPress: (d) => {
                // Tap to dodge, keep holding to block.
                const st = stick.current;
                if (st.blockTimer) clearTimeout(st.blockTimer);
                st.blockTimer = null;
                setKey("dodge", d);
                if (d) st.blockTimer = setTimeout(() => setKey("block", true), 220);
                else setKey("block", false);
              },
            }}
          />
          <InventoryBar
            slots={carried.map((w) => ({
              key: w, item: w, name: ITEMS[w].name,
              dim: w !== "fists" && arms !== null && !arms.split(",").includes(w),
              note: w !== "fists" && arms !== null && !arms.split(",").includes(w) ? "thrown" : undefined,
            }))}
            selected={weapon}
            onSelect={(k) => pickSlot(carried.indexOf(k as WeaponId))}
            hint="Tap a weapon to switch"
          />
        </div>
      )}
      {!touch && !watching && (
        <div className="flex flex-col items-center gap-2">
          <InventoryBar
            inline
            slots={carried.map((w) => ({
              key: w, item: w, name: ITEMS[w].name,
              dim: w !== "fists" && arms !== null && !arms.split(",").includes(w),
              note: w !== "fists" && arms !== null && !arms.split(",").includes(w) ? "thrown" : undefined,
            }))}
            selected={weapon}
            onSelect={(k) => pickSlot(carried.indexOf(k as WeaponId))}
            capacity={carried.length}
          />
          <p className="text-xs text-gray-500 text-center leading-7">
            Move <Kbd>A</Kbd><Kbd>D</Kbd> · Sprint <Kbd>Shift</Kbd> · Jump <Kbd>W</Kbd> · Hit <Kbd>J</Kbd> · Weapon <Kbd>K</Kbd> ·
            Throw <Kbd>I</Kbd> · Dodge <Kbd>Space</Kbd> · Block (hold) <Kbd>L</Kbd> · Switch weapon <Kbd>1</Kbd>-<Kbd>6</Kbd> ·
            Escape: hold against the edge of the arena
          </p>
        </div>
      )}
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="px-1.5 py-0.5 mx-0.5 rounded-md bg-white/[0.06] border border-white/10 text-gray-300 font-sans text-[11px]">{children}</kbd>;
}
