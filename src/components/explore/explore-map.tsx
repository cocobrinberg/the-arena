"use client";

// The arena you actually walk around in. Move with the joystick (hold it
// to sprint), pick things up by walking over them, break open crates, throw
// things, jump over fires, and chase down other tributes. Everything you do
// is saved to the server as you go; when the host ends the round, the round
// is settled from what you did here.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { submitExplore } from "@/lib/server/actions";
import { registerFlush } from "@/lib/explore/flush";
import { createRng } from "@/lib/engine/rng";
import { sfx } from "@/lib/sfx";
import {
  ARENA_R, CENTER, HORN_R, MAX_ITEMS, OUTER_ZONES, WORLD,
  buildWorld, emptyReport, hashString, parseReport, pointIn, spawnItem, zoneAt,
  type ExploreReport, type Spawn,
} from "@/lib/explore/world";
import {
  DISTRICT_COLORS, ITEMS, POISON_DAMAGE, ZONES, phaseEndsAt, phaseLabel,
  type Game, type ItemId, type Tribute, type WeaponId, type Zone,
} from "@/lib/game";
import { Icon } from "@/components/icons";
import {
  ActionPad, InventoryBar, Joystick, LandscapeGate, SPRINT_AFTER_MS, useIsTouch,
} from "@/components/controls/touch-controls";
import { Explore3D } from "./explore-3d";
import { IncomingTalk, TalkPanel, useTalk } from "@/components/talk/talk";
import { arenaTheme } from "@/lib/explore/themes";

type Props = {
  game: Game; me: Tribute; tributes: Tribute[];
  paused: boolean; // a fight is on screen
  busyIds: Set<string>; // tributes already in a fight
  serverOffset: number;
  onAttack: (id: string) => Promise<string | null>; // starts a fight now; returns an error
};

type Drop = { key: string; item: ItemId; x: number; y: number; fx: number; fy: number; tx: number; ty: number; t: number; landed: boolean };
type Shot = { x: number; y: number; vx: number; vy: number; ttl: number };
type Toast = { id: number; text: string; tone: "good" | "bad" | "info" };
type Obstacle = { x: number; y: number; r: number; kind: "tree" | "rock" | "deadtree" };
type Decor = { x: number; y: number; kind: "flower" | "grass" | "reed" | "puddle" | "pebble"; s: number; c: string };

const WALK = 150; // px per second
const SPRINT = 1.75;
const JUMP_TIME = 0.55;
const WEAPON_REACH: Record<WeaponId, number> = { fists: 46, knives: 58, spear: 96, axe: 72, bow: 46 };
const ZONE_GROUND: Record<Zone, string> = {
  cornucopia: "#8a7a55", forest: "#1f4d2b", river: "#3f6b48", cliffs: "#6b6560", meadow: "#6f9a3f", swamp: "#2f3d2a",
};
const isWeapon = (i: ItemId): i is WeaponId => !!ITEMS[i].weapon;
const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);

// The same scenery for every player in a game, dressed for its arena.
function buildScenery(gameId: string) {
  const theme = arenaTheme(gameId);
  const rng = createRng(hashString(`scenery:${gameId}`));
  const obstacles: Obstacle[] = [];
  const decor: Decor[] = [];
  const river: { x: number; y: number }[] = [];
  if (theme.water === "ring") {
    // Salt water all the way around the island the horn sits on.
    const r = HORN_R + 90;
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      river.push({ x: CENTER + Math.cos(a) * r, y: CENTER + Math.sin(a) * r });
    }
  } else {
    const ri = OUTER_ZONES.indexOf("river");
    const base = (ri + 0.5) * ((Math.PI * 2) / OUTER_ZONES.length);
    for (let r = HORN_R - 20; r <= ARENA_R + 40; r += 40) {
      const a = base + Math.sin(r / 140) * 0.16;
      river.push({ x: CENTER + Math.cos(a) * r, y: CENTER + Math.sin(a) * r });
    }
  }
  const nearRiver = (x: number, y: number) => river.some((p) => dist(p.x, p.y, x, y) < 70);
  const place = (zone: Zone, n: number, fn: (p: { x: number; y: number }) => void) => {
    for (let i = 0; i < Math.round(n); i++) {
      const p = pointIn(zone, rng, 30);
      if (!nearRiver(p.x, p.y)) fn(p);
    }
  };
  const T = theme.trees;
  const R = theme.rocks;
  const F = theme.flowers;
  place("forest", 140 * T, (p) => obstacles.push({ ...p, r: 16 + rng.int(0, 14), kind: "tree" }));
  place("river", 25 * T, (p) => obstacles.push({ ...p, r: 14 + rng.int(0, 8), kind: "tree" }));
  place("cliffs", (theme.id === "island" ? 60 : 0) * T, (p) => obstacles.push({ ...p, r: 16 + rng.int(0, 12), kind: "tree" }));
  place("swamp", (theme.id === "island" ? 50 : 0) * T, (p) => obstacles.push({ ...p, r: 14 + rng.int(0, 10), kind: "tree" }));
  place("cliffs", 70 * R, (p) => obstacles.push({ ...p, r: 18 + rng.int(0, 22), kind: "rock" }));
  place("swamp", theme.id === "stadium" ? 45 : 30, (p) => obstacles.push({ ...p, r: 10 + rng.int(0, 6), kind: "deadtree" }));
  place("meadow", 10 * R, (p) => obstacles.push({ ...p, r: 14 + rng.int(0, 6), kind: "rock" }));
  if (theme.id === "stadium") {
    // Rubble everywhere.
    for (const z of ["forest", "river", "meadow"] as Zone[]) place(z, 45, (p) => obstacles.push({ ...p, r: 12 + rng.int(0, 20), kind: "rock" }));
  }
  const petals = ["#fde047", "#f9a8d4", "#ffffff", "#c4b5fd", "#fb7185", "#f97316"];
  place("meadow", 260 * Math.max(F, 0.15), (p) => decor.push({ ...p, kind: F > 0 && rng.chance(0.5) ? "flower" : "grass", s: 2 + rng.next() * 3, c: F > 0 ? rng.pick(petals) : "#8a8366" }));
  if (F > 1) {
    for (const z of ["forest", "river", "swamp", "cornucopia"] as Zone[]) {
      place(z, 90 * (F - 1), (p) => decor.push({ ...p, kind: "flower", s: 2 + rng.next() * 3, c: rng.pick(petals) }));
    }
  }
  place("swamp", 60, (p) => decor.push({ ...p, kind: "puddle", s: 20 + rng.next() * 40, c: "#1c2a24" }));
  place("forest", 120, (p) => decor.push({ ...p, kind: theme.id === "stadium" ? "pebble" : "grass", s: 2 + rng.next() * 2, c: theme.id === "stadium" ? "#8b847c" : "#2f6b3a" }));
  place("cliffs", 140, (p) => decor.push({ ...p, kind: "pebble", s: 2 + rng.next() * 3, c: "#8b847c" }));
  place("cornucopia", 30, (p) => decor.push({ ...p, kind: "pebble", s: 2 + rng.next() * 2, c: "#a8946a" }));
  for (const p of river) for (let k = 0; k < 2; k++) {
    decor.push({ x: p.x + rng.int(-70, 70), y: p.y + rng.int(-70, 70), kind: "reed", s: 6 + rng.next() * 6, c: "#4d7c3a" });
  }
  // Keep the horn and its ring clear.
  const clear = obstacles.filter((o) => dist(o.x, o.y, CENTER, CENTER) > HORN_R + 70);
  return { obstacles: clear, decor, river };
}

export default function ExploreMap({ game, me, tributes, paused, busyIds, serverOffset, onAttack }: Props) {
  const touch = useIsTouch();
  const canvas = useRef<HTMLCanvasElement>(null);
  const canvas3d = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  // A new world each phase (fresh supplies), not on every live update.
  const worldKey = JSON.stringify([game.id, game.day, game.phase, game.twist, game.arena_event, game.closed_zones, me.id]);
  const world = useMemo(() => buildWorld(game, me), [worldKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const scenery = useMemo(() => buildScenery(game.id), [game.id]);
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (touch) queueMicrotask(() => setFull(true));
  }, [touch]);
  const pausedRef = useRef(paused);
  const busyRef = useRef(busyIds);
  const aliveRef = useRef(new Map<string, boolean>(tributes.map((t) => [t.id, t.alive])));
  useEffect(() => {
    pausedRef.current = paused;
    busyRef.current = busyIds;
    aliveRef.current = new Map(tributes.map((t) => [t.id, t.alive]));
  }, [paused, busyIds, tributes]);
  const spotPoison = me.survival >= 4 || me.skill === "traps";

  // ---- what the player has done this phase (React state for the HUD, refs for the loop)
  const report = useRef<ExploreReport>(emptyReport(world.start));
  // ---- live state for the game loop
  const player = useRef({
    x: world.start.x, y: world.start.y, fx: 1, fy: 0, z: 0, spd: 0, jumpT: 0, stamina: 100,
    swingT: 0, swingReach: 46, hp: me.health, hunger: me.hunger, hurtAcc: 0, burnAcc: 0, dead: false,
  });
  const started = useRef(false); // false until the first world: later phases keep your position
  const baseHp = useRef(me.health);
  const input = useRef({ mx: 0, my: 0, sprint: false, keys: new Set<string>(), keyHeldSince: null as number | null });
  const drops = useRef<Drop[]>([]);
  const shots = useRef<Shot[]>([]);
  const crates = useRef(new Map<string, number>()); // spawn id -> hits taken
  const snares = useRef<{ x: number; y: number }[]>([]);
  const embers = useRef<{ x: number; y: number; vy: number; life: number }[]>([]);
  const gongAt = useRef<number | null>(null);
  const attackCd = useRef(0);
  // Camera: pulled in for fights and conversations, back on long walks.
  const fightCam = useRef<{ id: string; until: number } | null>(null);
  const talking = useRef<string | null>(null);
  const nearRef = useRef<string | null>(null);
  const talk = useTalk(game.id, me.id);
  const [talkTo, setTalkTo] = useState<string | null>(null);
  useEffect(() => {
    talking.current = talkTo;
  }, [talkTo]);

  const [inv, setInv] = useState<ItemId[]>(me.inventory);
  const invRef = useRef<ItemId[]>(me.inventory);
  const initialSel = me.inventory.length ? Math.max(0, me.inventory.findIndex(isWeapon)) : -1;
  const [sel, setSel] = useState<number>(initialSel);
  const selRef = useRef(initialSel);
  const [hud, setHud] = useState({ hp: me.health, hunger: me.hunger, stamina: 100, zone: (me.location ?? "cornucopia") as Zone, near: null as string | null, burning: false, cloak: false, target: null as string | null, ally: null as string | null });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [restored, setRestored] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Everyone else (the dead too, so a tribute who falls mid-phase leaves a body).
  const othersKey = tributes.filter((t) => t.id !== me.id).map((t) => t.id).join(",");
  const others = useMemo(
    () => tributes.filter((t) => t.id !== me.id).map((t) => {
      const rng = createRng(hashString(`${t.id}:${game.day}:${game.phase}`));
      const podium = (() => {
        const a = ((t.district - 1) / 12) * Math.PI * 2 + rng.next() * 0.3;
        return { x: CENTER + Math.cos(a) * (HORN_R + 40), y: CENTER + Math.sin(a) * (HORN_R + 40) };
      })();
      const home = game.phase === "bloodbath" ? podium : pointIn((t.location ?? "cornucopia") as Zone, rng, 100);
      // Bloodbath: most charge the horn and brawl; a few cowards run for the trees.
      const flees = t.personality === "survivor" && rng.chance(0.6);
      const ra = rng.next() * Math.PI * 2;
      const rr = flees ? HORN_R + 260 + rng.next() * 300 : 40 + rng.next() * (HORN_R - 90);
      const rally = flees
        ? { x: CENTER + (podium.x - CENTER) / (HORN_R + 40) * rr, y: CENTER + (podium.y - CENTER) / (HORN_R + 40) * rr }
        : { x: CENTER + Math.cos(ra) * rr, y: CENTER + Math.sin(ra) * rr };
      return {
        t, home, rally, flees, aliveAtStart: t.alive,
        phase: rng.next() * Math.PI * 2, speed: 0.15 + rng.next() * 0.25, radius: 30 + rng.next() * 70,
        run: 150 + rng.next() * 90, swingEvery: 0.7 + rng.next() * 0.9,
      };
    }),
    // Only rebuild when the cast or the phase changes; alive/dead is read live from aliveRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [othersKey, me.id, game.day, game.phase],
  );
  const othersPos = useRef(new Map<string, { x: number; y: number; swing: number; dead: boolean }>());

  const toast = useCallback((text: string, tone: Toast["tone"] = "info") => {
    const id = Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2600);
  }, []);

  // ---- saving
  const dirty = useRef(false);
  const inflight = useRef<Promise<void> | null>(null);
  // Sends your progress if anything changed; resolves once the server has it.
  const save = useCallback(async (): Promise<void> => {
    if (inflight.current) await inflight.current;
    if (!dirty.current) {
      if (inflight.current) await inflight.current;
      return;
    }
    dirty.current = false;
    const send = (async () => {
      const r = await submitExplore(game.id, game.day, game.phase, JSON.stringify(report.current)).catch(() => ({ ok: false as const, error: "Couldn't reach the server." }));
      setSaveError(r.ok ? null : r.error);
    })();
    inflight.current = send;
    try {
      await send;
    } finally {
      if (inflight.current === send) inflight.current = null;
    }
  }, [game.id, game.day, game.phase]);
  // A fight about to start can make sure it sees your latest gear.
  useEffect(() => registerFlush(save), [save]);
  const markDirty = useCallback(() => {
    dirty.current = true;
  }, []);
  useEffect(() => {
    const id = setInterval(() => void save(), 2500);
    return () => clearInterval(id);
  }, [save]);

  // What's in your hand goes into your progress report (a fight starts you
  // with it), and any change to what you carry is sent straight away, so a
  // fight that breaks out now sees the weapon you just grabbed.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);
  const noteHeld = useCallback(() => {
    const held = invRef.current[selRef.current] ?? null;
    if (report.current.held !== held) {
      report.current.held = held;
      dirty.current = true;
    }
    // After the current action finishes recording what changed.
    queueMicrotask(() => void saveRef.current());
  }, []);

  // Something is always selected while you carry anything: the item you
  // had, or (if it's gone) your first weapon, else the first item.
  const setInventory = useCallback((next: ItemId[]) => {
    const prev = invRef.current;
    const was = prev[selRef.current];
    invRef.current = next;
    setInv(next);
    let k = selRef.current;
    if (was && next[k] !== was) k = next.indexOf(was);
    const firstWeapon = next.findIndex(isWeapon);
    // Holding something that isn't a weapon and just got your first weapon? Take it in hand.
    if (k >= 0 && next[k] && !isWeapon(next[k]) && firstWeapon >= 0 && !prev.some(isWeapon)) k = firstWeapon;
    if (k < 0 || k >= next.length) k = next.length ? (firstWeapon >= 0 ? firstWeapon : 0) : -1;
    if (k !== selRef.current) {
      selRef.current = k;
      setSel(k);
    }
    noteHeld();
  }, [noteHeld]);

  // Your inventory = what the server says you have, plus what you've done this phase.
  const derivedInventory = useCallback((r: ExploreReport) => {
    const byId = new Map(world.spawns.map((s) => [s.id, s]));
    const next = [...me.inventory];
    for (const id of r.picked) {
      const s = byId.get(id);
      const item = s ? spawnItem(s) : null;
      if (item) next.push(item);
    }
    for (const i of [...r.used, ...r.lost]) {
      const k = next.indexOf(i);
      if (k >= 0) next.splice(k, 1);
    }
    return next.slice(0, MAX_ITEMS);
  }, [world, me.inventory]);

  // ---- restore after a reload
  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("choices").select("choice_id")
      .eq("tribute_id", me.id).eq("day", game.day).eq("phase", game.phase)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        const r = data?.choice_id ? parseReport(data.choice_id as string) : null;
        if (r) {
          report.current = r;
          setInventory(derivedInventory(r));
          player.current.x = r.x;
          player.current.y = r.y;
        }
        setRestored(true);
      });
    return () => {
      cancelled = true;
    };
    // Restore once per phase.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.id, game.day, game.phase]);

  // A new phase: fresh supplies, but you stay where you were.
  useEffect(() => {
    const p = player.current;
    const keep = started.current && !p.dead;
    started.current = true;
    report.current = emptyReport(keep ? { x: Math.round(p.x), y: Math.round(p.y) } : world.start);
    Object.assign(p, keep ? { hp: me.health, hunger: me.hunger } : { x: world.start.x, y: world.start.y, hp: me.health, hunger: me.hunger, dead: false });
    baseHp.current = me.health;
    drops.current = [];
    shots.current = [];
    crates.current = new Map();
    snares.current = [];
    gongAt.current = game.phase === "bloodbath" ? performance.now() : null;
    queueMicrotask(() => setInventory(me.inventory));
    // A new world means a new phase.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world]);

  // The server changed you mid-phase (you won a fight, got looted, got hurt): catch up.
  const invKey = me.inventory.join(",");
  useEffect(() => {
    queueMicrotask(() => setInventory(derivedInventory(report.current)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invKey]);
  useEffect(() => {
    player.current.hp = Math.max(0, Math.min(100, player.current.hp + me.health - baseHp.current));
    baseHp.current = me.health;
  }, [me.health]);

  // ---- actions
  const pickedSet = () => new Set(report.current.picked);

  const removeFromInv = (item: ItemId) => {
    const next = [...invRef.current];
    const i = next.indexOf(item);
    if (i < 0) return false;
    next.splice(i, 1);
    setInventory(next);
    return true;
  };

  // Hit someone on the map and the fight starts right now.
  const hitTribute = useCallback((id: string) => {
    const now = performance.now();
    if (now < attackCd.current || pausedRef.current) return;
    attackCd.current = now + 2500;
    const t = tributes.find((x) => x.id === id);
    if (!t || !aliveRef.current.get(id)) return;
    if (busyRef.current.has(id)) {
      toast(`${t.name} is already fighting someone.`, "info");
      return;
    }
    sfx.hit(true);
    toast(`⚔️ You went for ${t.name}!`, "bad");
    fightCam.current = { id, until: now + 2600 };
    setTalkTo(null);
    report.current.ally = null;
    void save();
    void onAttack(id).then((err) => {
      if (err) toast(err, "info");
    });
  }, [tributes, toast, onAttack, save]);

  const damageCrate = (s: Spawn, dmg: number) => {
    const hits = (crates.current.get(s.id) ?? 0) + dmg;
    crates.current.set(s.id, hits);
    sfx.block();
    if (hits >= 3) toast("📦 The crate splits open!", "good");
  };

  // Swing at whatever is in front of you: crates, then tributes.
  const swing = useCallback((reach: number, power: number, how: string) => {
    const p = player.current;
    if (p.swingT > 0 || p.dead) return;
    p.swingT = 0.25;
    p.swingReach = reach;
    sfx.swing(power > 1);
    const hx = p.x + p.fx * reach * 0.6;
    const hy = p.y + p.fy * reach * 0.6;
    const picked = pickedSet();
    for (const s of world.spawns) {
      if (!s.crate || picked.has(s.id) || (crates.current.get(s.id) ?? 0) >= 3) continue;
      if (dist(s.x, s.y, hx, hy) < reach * 0.7 + 18) {
        damageCrate(s, power);
        return;
      }
    }
    for (const [id, pos] of othersPos.current) {
      if (pos.dead) continue;
      if (dist(pos.x, pos.y, hx, hy) < reach * 0.6 + 22) {
        hitTribute(id);
        return;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, hitTribute]);

  const doHit = useCallback(() => swing(46, 1, "punched"), [swing]);

  const doUse = useCallback(() => {
    const p = player.current;
    if (p.dead) return;
    const item = invRef.current[selRef.current];
    if (!item || isWeapon(item)) {
      const w = (item ?? "fists") as WeaponId;
      if (w === "bow") {
        if (p.swingT > 0) return;
        p.swingT = 0.35;
        sfx.shoot();
        shots.current.push({ x: p.x, y: p.y, vx: p.fx * 620, vy: p.fy * 620, ttl: 0.9 });
        return;
      }
      swing(WEAPON_REACH[w], w === "axe" ? 3 : w === "fists" ? 1 : 2, w === "fists" ? "punched" : "attacked");
      return;
    }
    const r = report.current;
    if (item === "cloak") {
      r.cloak = !r.cloak;
      markDirty();
      toast(r.cloak ? "🧥 You pull the cloak around you. Harder to find." : "🧥 You take the cloak off.", "info");
      return;
    }
    if (!removeFromInv(item)) return;
    r.used.push(item);
    markDirty();
    sfx.chime();
    if (item === "food") {
      p.hunger = Math.max(0, p.hunger - 45);
      toast("🍖 You wolf down the rations.", "good");
    } else if (item === "tainted") {
      p.hp = Math.max(0, p.hp - POISON_DAMAGE);
      sfx.hit(false);
      toast(`🤢 The rations were poisoned! -${POISON_DAMAGE} health`, "bad");
    } else if (item === "water") {
      p.hunger = Math.max(0, p.hunger - 20);
      p.hp = Math.min(100, p.hp + 5);
      toast("💧 Cold, clean water.", "good");
    } else if (item === "medkit") {
      p.hp = Math.min(100, p.hp + 35);
      toast("🩹 You patch up your wounds. +35 health", "good");
    } else if (item === "snare") {
      snares.current.push({ x: p.x, y: p.y });
      toast("🪢 Snare set. It may catch something by the end of the round.", "info");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swing, markDirty, toast]);

  const doThrow = useCallback(() => {
    const p = player.current;
    if (p.dead) return;
    const item = invRef.current[selRef.current];
    if (!item || !isWeapon(item)) {
      toast("Select a weapon in your inventory to throw it.", "info");
      return;
    }
    if (!removeFromInv(item)) return;
    report.current.lost.push(item);
    markDirty();
    sfx.swing(true);
    const tx = Math.max(40, Math.min(WORLD - 40, p.x + p.fx * 230));
    const ty = Math.max(40, Math.min(WORLD - 40, p.y + p.fy * 230));
    drops.current.push({ key: `d${Math.random()}`, item, x: p.x, y: p.y, fx: p.x, fy: p.y, tx, ty, t: 0, landed: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markDirty, toast]);

  const doJump = useCallback(() => {
    const p = player.current;
    if (p.z > 0 || p.dead) return;
    p.jumpT = JUMP_TIME;
  }, []);

  // Picking a slot always selects it; there's no deselecting into empty hands.
  const select = useCallback((i: number) => {
    if (i < 0 || i >= invRef.current.length) return;
    selRef.current = i;
    setSel(i);
    noteHeld();
  }, [noteHeld]);

  // Before asking a player to be allies, put it in your map report so the
  // server can see you asked when they accept.
  const offerAlliance = useCallback(async (id: string) => {
    report.current.ally = id;
    report.current.target = null;
    dirty.current = false;
    await submitExplore(game.id, game.day, game.phase, JSON.stringify(report.current)).catch(() => null);
  }, [game.id, game.day, game.phase]);

  // ---- keyboard
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      const k = e.code;
      const moveKey = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(k);
      if (moveKey || ["Space", "KeyJ", "KeyK", "KeyI", "KeyL", "ShiftLeft", "ShiftRight"].includes(k)) e.preventDefault();
      if (e.repeat) return;
      input.current.keys.add(k);
      if (moveKey && input.current.keyHeldSince === null) input.current.keyHeldSince = performance.now();
      if (k === "KeyJ") doHit();
      if (k === "KeyK") doUse();
      if (k === "KeyI" || k === "KeyL") doThrow();
      if (k === "Space") doJump();
      if (k === "KeyT" && nearRef.current) setTalkTo((cur) => (cur ? null : nearRef.current));
      const digit = /^Digit([1-6])$/.exec(k);
      if (digit) select(Number(digit[1]) - 1);
    };
    const up = (e: KeyboardEvent) => {
      input.current.keys.delete(e.code);
      const anyMove = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].some((k) => input.current.keys.has(k));
      if (!anyMove) input.current.keyHeldSince = null;
    };
    const blur = () => {
      input.current.keys.clear();
      input.current.keyHeldSince = null;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [doHit, doUse, doThrow, doJump, select]);

  // ---- the game loop
  useEffect(() => {
    const cv = canvas.current;
    const cv3 = canvas3d.current;
    if (!cv || !cv3) return;
    const three = new Explore3D(cv3, world, scenery, DISTRICT_COLORS[(me.district - 1) % DISTRICT_COLORS.length], others.map((o) => o.t), spotPoison, arenaTheme(game.id));
    let lastDt = 0.016;
    const ctx = cv.getContext("2d")!;
    let raf = 0;
    let last = performance.now();
    let hudTick = 0;
    let lastSent = { x: report.current.x, y: report.current.y };
    let zoom = 1;
    let movingFor = 0;
    let cam = { zoom: 1, x: player.current.x, y: player.current.y };

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = cv.getBoundingClientRect();
      cv.width = Math.round(r.width * dpr);
      cv.height = Math.round(r.height * dpr);
      three.resize(Math.round(r.width * dpr), Math.round(r.height * dpr));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);

    const collide = (x: number, y: number) => {
      for (const o of scenery.obstacles) {
        const d = dist(o.x, o.y, x, y);
        const min = o.r + 12;
        if (d < min && d > 0.01) {
          x = o.x + ((x - o.x) / d) * min;
          y = o.y + ((y - o.y) / d) * min;
        }
      }
      const dc = dist(x, y, CENTER, CENTER);
      if (dc > ARENA_R - 14) {
        x = CENTER + ((x - CENTER) / dc) * (ARENA_R - 14);
        y = CENTER + ((y - CENTER) / dc) * (ARENA_R - 14);
      }
      return { x, y };
    };
    const inRiver = (x: number, y: number) => scenery.river.some((p) => dist(p.x, p.y, x, y) < 42);

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (pausedRef.current) {
        // A fight is on screen: the map holds still (and nothing burns you) until it's over.
        if (gongAt.current !== null) gongAt.current += dt * 1000;
        raf = requestAnimationFrame(tick);
        return;
      }
      lastDt = dt;
      const p = player.current;
      const inp = input.current;
      const r = report.current;
      const frozen = gongAt.current !== null && now - gongAt.current < 3000 && r.picked.length === 0;

      // movement input: joystick or keys
      let mx = inp.mx;
      let my = inp.my;
      const k = inp.keys;
      const kx = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
      const ky = (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0) - (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0);
      let sprint = inp.sprint;
      if (kx || ky) {
        const l = Math.hypot(kx, ky);
        mx = kx / l;
        my = ky / l;
        sprint = k.has("ShiftLeft") || k.has("ShiftRight") ||
          (inp.keyHeldSince !== null && now - inp.keyHeldSince > SPRINT_AFTER_MS);
      }
      if (talking.current) {
        mx = 0;
        my = 0;
      }
      const mag = Math.min(1, Math.hypot(mx, my));
      if (!p.dead && !frozen && mag > 0.1) {
        p.fx = mx / (Math.hypot(mx, my) || 1);
        p.fy = my / (Math.hypot(mx, my) || 1);
        const canSprint = sprint && p.stamina > 2;
        let speed = WALK * (0.4 + 0.6 * mag) * (canSprint ? SPRINT : 1) * (1 + (me.speed - 3) * 0.06);
        if (inRiver(p.x, p.y) && p.z <= 0) speed *= 0.5;
        if (canSprint) p.stamina = Math.max(0, p.stamina - 22 * dt);
        const n = collide(p.x + p.fx * speed * dt * mag, p.y + p.fy * speed * dt * mag);
        p.spd = mag * (canSprint ? 1 : 0.5);
        p.x = n.x;
        p.y = n.y;
        if (!canSprint) p.stamina = Math.min(100, p.stamina + 10 * dt);
      } else {
        p.spd = 0;
        p.stamina = Math.min(100, p.stamina + 18 * dt);
      }

      // jump
      if (p.jumpT > 0) {
        p.jumpT = Math.max(0, p.jumpT - dt);
        const t = 1 - p.jumpT / JUMP_TIME;
        p.z = Math.sin(t * Math.PI) * 26;
      } else p.z = 0;
      if (p.swingT > 0) p.swingT = Math.max(0, p.swingT - dt);

      // pickups
      const picked = new Set(r.picked);
      if (!p.dead) {
        for (const s of world.spawns) {
          if (picked.has(s.id)) continue;
          if (s.crate && (crates.current.get(s.id) ?? 0) < 3) continue;
          if (dist(s.x, s.y, p.x, p.y) > 30) continue;
          if (s.kind === "berries") {
            r.picked.push(s.id);
            markDirty();
            if (s.poison) {
              p.hp = Math.max(0, p.hp - POISON_DAMAGE);
              sfx.hit(false);
              toast(`☠️ Nightlock! The berries were poisonous. -${POISON_DAMAGE} health`, "bad");
            } else {
              p.hunger = Math.max(0, p.hunger - 12);
              sfx.chime();
              toast("🫐 A handful of berries. A little less hungry.", "good");
            }
            continue;
          }
          if (invRef.current.length >= MAX_ITEMS) {
            if (hudTick % 40 === 0) toast("🎒 Your inventory is full. Throw something away first.", "bad");
            continue;
          }
          r.picked.push(s.id);
          markDirty();
          sfx.chime();
          const got = spawnItem(s)!;
          setInventory([...invRef.current, got]);
          toast(got === "tainted" && spotPoison ? "🍖 These rations smell off. Better not eat them." : `+ ${ITEMS[got].emoji} ${ITEMS[got].name}`, got === "tainted" && spotPoison ? "bad" : "good");
        }
        for (const d of drops.current) {
          if (!d.landed || dist(d.x, d.y, p.x, p.y) > 30 || invRef.current.length >= MAX_ITEMS) continue;
          d.key = "";
          const li = r.lost.indexOf(d.item);
          if (li >= 0) r.lost.splice(li, 1);
          markDirty();
          setInventory([...invRef.current, d.item]);
          toast(`+ ${ITEMS[d.item].emoji} ${ITEMS[d.item].name}`, "good");
        }
        drops.current = drops.current.filter((d) => d.key !== "");
      }

      // thrown things in flight
      for (const d of drops.current) {
        if (d.landed) continue;
        d.t = Math.min(1, d.t + dt * 2.6);
        d.x = d.fx + (d.tx - d.fx) * d.t;
        d.y = d.fy + (d.ty - d.fy) * d.t;
        if (isWeapon(d.item)) {
          for (const [id, pos] of othersPos.current) {
            if (pos.dead) continue;
            if (dist(pos.x, pos.y, d.x, d.y) < 34) {
              hitTribute(id);
              d.tx = d.x;
              d.ty = d.y;
              d.t = 1;
            }
          }
          for (const s of world.spawns) {
            if (s.crate && !picked.has(s.id) && (crates.current.get(s.id) ?? 0) < 3 && dist(s.x, s.y, d.x, d.y) < 28) {
              damageCrate(s, 3);
              d.tx = d.x;
              d.ty = d.y;
              d.t = 1;
            }
          }
        }
        if (d.t >= 1) {
          d.landed = true;
          const fire = world.hazards.find((h) => h.kind === "fire" && dist(h.x, h.y, d.x, d.y) < h.r);
          if (fire) {
            r.burned.push(d.item);
            markDirty();
            d.key = "";
            toast(`🔥 Your ${ITEMS[d.item].name.toLowerCase()} landed in the fire and burned up.`, "bad");
          }
        }
      }
      drops.current = drops.current.filter((d) => d.key !== "");

      // arrows
      for (const s of shots.current) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.ttl -= dt;
        for (const [id, pos] of othersPos.current) {
          if (pos.dead) continue;
          if (dist(pos.x, pos.y, s.x, s.y) < 26) {
            hitTribute(id);
            s.ttl = 0;
          }
        }
        for (const sp of world.spawns) {
          if (sp.crate && !picked.has(sp.id) && (crates.current.get(sp.id) ?? 0) < 3 && dist(sp.x, sp.y, s.x, s.y) < 24) {
            damageCrate(sp, 3);
            s.ttl = 0;
          }
        }
      }
      shots.current = shots.current.filter((s) => s.ttl > 0);

      // hazards: fire burns you and your things; fog and closed zones just hurt
      let burning = false;
      if (!p.dead && p.z <= 0 && !frozen) {
        let dps = 0;
        for (const h of world.hazards) {
          if (dist(h.x, h.y, p.x, p.y) < h.r) {
            if (h.kind === "fire") {
              burning = true;
              dps = Math.max(dps, 9);
            } else dps = Math.max(dps, 4);
          }
        }
        const zone = zoneAt(p.x, p.y);
        if (world.closed.includes(zone)) dps = Math.max(dps, 5);
        if (dps > 0) {
          p.hurtAcc += dps * dt;
          if (p.hurtAcc >= 1) {
            const n = Math.floor(p.hurtAcc);
            p.hurtAcc -= n;
            p.hp = Math.max(0, p.hp - n);
            r.hurt = Math.min(100, r.hurt + n);
            markDirty();
          }
        }
        if (burning) {
          p.burnAcc += dt;
          if (p.burnAcc >= 1.1 && invRef.current.length) {
            p.burnAcc = 0;
            const items = invRef.current;
            const victim = items[Math.floor(Math.random() * items.length)];
            removeFromInv(victim);
            if (victim === "cloak") r.cloak = false;
            r.lost.push(victim);
            r.burned.push(victim);
            markDirty();
            sfx.hit(false);
            toast(`🔥 Your ${ITEMS[victim].emoji} ${ITEMS[victim].name.toLowerCase()} caught fire and burned!`, "bad");
          }
        } else p.burnAcc = Math.max(0, p.burnAcc - dt);
        if (p.hp <= 0) {
          p.dead = true;
          r.done = true;
          markDirty();
          toast("💀 You collapsed. You won't last the night.", "bad");
        }
      }

      // where everyone else is
      const tsec = now / 1000;
      const sinceGong = gongAt.current === null ? null : (now - gongAt.current) / 1000 - 3;
      for (const o of others) {
        const prev = othersPos.current.get(o.t.id);
        const isAlive = aliveRef.current.get(o.t.id) ?? false;
        if (!o.aliveAtStart) {
          othersPos.current.delete(o.t.id);
          continue;
        }
        if (!isAlive) {
          // Fell this phase: the body stays where they dropped.
          if (prev) othersPos.current.set(o.t.id, { ...prev, swing: -1, dead: true });
          continue;
        }
        if (sinceGong !== null) {
          // The bloodbath: everyone sprints for the horn and it turns into one big brawl.
          if (sinceGong < 0) {
            othersPos.current.set(o.t.id, { x: o.home.x, y: o.home.y, swing: -1, dead: false });
            continue;
          }
          const d = dist(o.home.x, o.home.y, o.rally.x, o.rally.y);
          const k = Math.min(1, (sinceGong * o.run) / Math.max(1, d));
          let x = o.home.x + (o.rally.x - o.home.x) * k;
          let y = o.home.y + (o.rally.y - o.home.y) * k;
          let swing = -1;
          if (k >= 1 && !o.flees) {
            // Circle and lunge at whoever is closest.
            const a = o.phase + tsec * 1.6;
            x += Math.cos(a) * 26;
            y += Math.sin(a * 1.4) * 18;
            const cyc = ((tsec + o.phase) % o.swingEvery) / o.swingEvery;
            swing = cyc < 0.35 ? cyc / 0.35 : -1;
          }
          othersPos.current.set(o.t.id, { x, y, swing, dead: false });
          continue;
        }
        const a = o.phase + tsec * o.speed;
        othersPos.current.set(o.t.id, {
          x: o.home.x + Math.cos(a) * o.radius,
          y: o.home.y + Math.sin(a * 1.3) * o.radius * 0.6,
          swing: -1,
          dead: false,
        });
      }

      // position for the report
      r.x = Math.round(p.x);
      r.y = Math.round(p.y);
      if (dist(r.x, r.y, lastSent.x, lastSent.y) > 60 && zoneAt(r.x, r.y) !== zoneAt(lastSent.x, lastSent.y)) {
        lastSent = { x: r.x, y: r.y };
        markDirty();
      } else if (dist(r.x, r.y, lastSent.x, lastSent.y) > 400) {
        lastSent = { x: r.x, y: r.y };
        markDirty();
      }

      // embers
      if (Math.random() < 0.6) {
        const fires = world.hazards.filter((h) => h.kind === "fire");
        const h = fires[Math.floor(Math.random() * fires.length)];
        if (h) embers.current.push({ x: h.x + (Math.random() - 0.5) * h.r, y: h.y + (Math.random() - 0.5) * h.r, vy: 20 + Math.random() * 30, life: 1 });
      }
      for (const e of embers.current) {
        e.y -= e.vy * dt;
        e.life -= dt * 0.9;
      }
      embers.current = embers.current.filter((e) => e.life > 0);

      // camera zoom
      let nearest = Infinity;
      for (const pos of othersPos.current.values()) {
        if (!pos.dead) nearest = Math.min(nearest, dist(pos.x, pos.y, p.x, p.y));
      }
      movingFor = p.spd > 0.05 ? movingFor + dt : Math.max(0, movingFor - dt * 3);
      const fc = fightCam.current && now < fightCam.current.until ? fightCam.current : null;
      const talkPos = talking.current ? othersPos.current.get(talking.current) : null;
      const focusPos = fc ? othersPos.current.get(fc.id) : talkPos;
      let wantZoom = 1;
      if (fc) wantZoom = 0.42;
      else if (talkPos) wantZoom = 0.55;
      else if (nearest < 280) wantZoom = 0.62 + 0.38 * Math.max(0, (nearest - 110) / 170);
      else if (movingFor > 1.5) wantZoom = 1 + Math.min(0.9, (movingFor - 1.5) * 0.35);
      // Pull in quickly, drift back out slowly.
      zoom += (wantZoom - zoom) * (1 - Math.pow(wantZoom < zoom ? 0.05 : 0.5, dt));
      cam = focusPos
        ? { zoom, x: (p.x + focusPos.x) / 2, y: (p.y + focusPos.y) / 2 }
        : { zoom, x: p.x, y: p.y };

      draw(ctx, cv, now, burning, frozen);

      // HUD at ~10 fps
      if (++hudTick % 6 === 0) {
        let near: string | null = null;
        for (const [id, pos] of othersPos.current) {
          if (pos.dead) continue;
          if (dist(pos.x, pos.y, p.x, p.y) < 110) {
            near = id;
            break;
          }
        }
        nearRef.current = near;
        const next = {
          hp: Math.round(p.hp), hunger: Math.round(p.hunger), stamina: Math.round(p.stamina),
          zone: zoneAt(p.x, p.y), near, burning, cloak: r.cloak, target: r.target, ally: r.ally,
        };
        setHud((h) => (JSON.stringify(h) === JSON.stringify(next) ? h : next));
      }
      raf = requestAnimationFrame(tick);
    };

    // ------------------------------------------------------------- drawing
    const draw = (c: CanvasRenderingContext2D, el: HTMLCanvasElement, now: number, burning: boolean, frozen: boolean) => {
      const W = el.width;
      const H = el.height;
      const p = player.current;
      const scale = Math.max(0.55, Math.min(1.5, Math.min(W, H) / 620));
      const sector = (Math.PI * 2) / OUTER_ZONES.length;
      const target = report.current.target;
      const held = invRef.current[selRef.current] ?? null;
      const others3d = [];
      for (const o of others) {
        const pos = othersPos.current.get(o.t.id);
        if (pos) others3d.push({ id: o.t.id, x: pos.x, y: pos.y, ally: me.ally_id === o.t.id, target: target === o.t.id, swing: pos.swing, dead: pos.dead });
      }
      three.render({
        now, dt: lastDt,
        player: { x: p.x, y: p.y, z: p.z, fx: p.fx, fy: p.fy, speed: p.spd, dead: p.dead, swingT: p.swingT, cloak: report.current.cloak, held, burning },
        others: others3d,
        picked: new Set(report.current.picked),
        crates: crates.current,
        drops: drops.current.map((d) => ({ key: d.key, item: d.item, x: d.x, y: d.y, arc: d.landed ? 0 : Math.sin(d.t * Math.PI) * 50 })),
        shots: shots.current,
        snares: snares.current,
        embers: embers.current,
        closedPulse: Math.sin(now / 300),
        cam,
      });

      // screen-space overlay on top of the 3D view
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, W, H);
      c.textAlign = "center";
      c.textBaseline = "middle";
      const tag = (x: number, y: number, text: string, color: string) => {
        const s = three.project(x, y, 54, W, H);
        if (!s.on) return;
        c.font = `bold ${Math.round(12 * scale * 1.2)}px system-ui, sans-serif`;
        const w = c.measureText(text).width + 12 * scale;
        c.fillStyle = "rgba(0,0,0,0.55)";
        c.beginPath();
        c.roundRect(s.x - w / 2, s.y - 10 * scale, w, 20 * scale, 6 * scale);
        c.fill();
        c.fillStyle = color;
        c.fillText(text, s.x, s.y + 1);
      };
      for (const o of others3d) {
        if (o.dead || dist(o.x, o.y, p.x, p.y) > 900) continue;
        const t = others.find((x) => x.t.id === o.id)!.t;
        tag(o.x, o.y, `${t.name}${o.ally ? " 🤝" : ""}`, o.ally ? "#6ee7b7" : o.target ? "#fca5a5" : "#ffffff");
      }
      tag(p.x, p.y, "YOU", "#fde68a");
      if (burning) {
        c.fillStyle = `rgba(249,115,22,${0.12 + Math.sin(now / 80) * 0.05})`;
        c.fillRect(0, 0, W, H);
      }

      // minimap
      const mm = Math.min(150, Math.min(W, H) * 0.22);
      const mx0 = W - mm - 12;
      const my0 = 12;
      const ms = mm / (ARENA_R * 2);
      c.save();
      c.globalAlpha = 0.85;
      c.translate(mx0 + mm / 2, my0 + mm / 2);
      OUTER_ZONES.forEach((z, i) => {
        c.beginPath();
        c.moveTo(0, 0);
        c.arc(0, 0, mm / 2, i * sector, (i + 1) * sector);
        c.closePath();
        c.fillStyle = world.closed.includes(z) ? "#7f1d1d" : world.eventZones.includes(z) ? "#9a3412" : ZONE_GROUND[z];
        c.fill();
        c.strokeStyle = "rgba(0,0,0,0.5)";
        c.lineWidth = 1;
        c.stroke();
      });
      c.beginPath();
      c.arc(0, 0, HORN_R * ms, 0, Math.PI * 2);
      c.fillStyle = "#d4a017";
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.6)";
      c.lineWidth = 2;
      c.beginPath();
      c.arc(0, 0, mm / 2, 0, Math.PI * 2);
      c.stroke();
      for (const o of others) {
        const pos = othersPos.current.get(o.t.id);
        if (!pos || dist(pos.x, pos.y, p.x, p.y) > 700) continue; // only those close enough to spot
        c.fillStyle = me.ally_id === o.t.id ? "#34d399" : "#f87171";
        c.beginPath();
        c.arc((pos.x - CENTER) * ms, (pos.y - CENTER) * ms, 2.5, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = "#ffffff";
      c.beginPath();
      c.arc((p.x - CENTER) * ms, (p.y - CENTER) * ms, 4, 0, Math.PI * 2);
      c.fill();
      c.restore();

      if (frozen && gongAt.current !== null) {
        const left = Math.ceil((3000 - (now - gongAt.current)) / 1000);
        c.font = `900 ${Math.round(90 * Math.min(1.4, scale))}px system-ui, sans-serif`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillStyle = "#fde68a";
        c.strokeStyle = "#000";
        c.lineWidth = 6;
        c.strokeText(String(left), W / 2, H / 3);
        c.fillText(String(left), W / 2, H / 3);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      three.dispose();
    };
    // The loop reads everything else through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, scenery, others, full]);

  // Save right away when the round is about to end or the tab hides.
  useEffect(() => {
    const flush = () => void save();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, [save]);

  const selected = inv[sel];
  const nearT = hud.near ? tributes.find((t) => t.id === hud.near) : null;
  const talkPeer = talkTo ? tributes.find((t) => t.id === talkTo && t.alive) ?? null : null;
  const useLabel = !selected || isWeapon(selected)
    ? (selected === "bow" ? "Shoot" : "Weapon")
    : selected === "cloak" ? (hud.cloak ? "Remove" : "Wear") : selected === "snare" ? "Set" : selected === "medkit" ? "Heal" : selected === "water" ? "Drink" : "Eat";

  const slots = inv.map((item, i) => ({
    key: String(i),
    item,
    name: ITEMS[item].name,
    note: item === "cloak" && hud.cloak ? "worn" : undefined,
    burning: hud.burning,
  }));

  return (
    <div
      ref={wrap}
      className={
        full
          ? "fixed inset-0 z-40 bg-black touch-none select-none"
          : "relative w-full h-[min(72vh,640px)] rounded-2xl overflow-hidden border border-zinc-800 bg-black select-none"
      }
    >
      <canvas ref={canvas3d} className="absolute inset-0 w-full h-full" />
      <canvas ref={canvas} className="absolute inset-0 w-full h-full" />
      <LandscapeGate active={touch && full} />

      {/* HUD */}
      <div className="absolute top-3 left-3 flex flex-col gap-1.5 pointer-events-none w-48 sm:w-56 rounded-xl bg-black/40 backdrop-blur-md border border-white/10 px-3 py-2.5">
        <div className="text-[10px] uppercase tracking-[0.18em] text-amber-200/90 font-semibold leading-tight">
          {phaseLabel(game.phase, game.day)} · {arenaTheme(game.id).zoneNames[hud.zone]}
          {world.eventZones.includes(hud.zone) && world.eventTitle ? <span className="text-orange-300"> · {world.eventTitle}</span> : null}
        </div>
        <HudBar label="Health" value={hud.hp} color={hud.hp > 60 ? "#7cc47f" : hud.hp > 30 ? "#e0b84f" : "#e2574c"} />
        <HudBar label="Food" value={100 - hud.hunger} color="#d9a05b" />
        <HudBar label="Stamina" value={hud.stamina} color="#86b6dc" />
      </div>

      <div className="absolute top-2 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 pointer-events-none w-[min(90%,26rem)] mt-16 sm:mt-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`text-sm font-medium px-3.5 py-1.5 rounded-lg shadow-lg animate-[fade-up_0.3s_ease-out] text-center backdrop-blur-md border-l-2 ${
              t.tone === "good" ? "bg-black/60 border-emerald-400 text-emerald-50" : t.tone === "bad" ? "bg-black/60 border-red-400 text-red-50" : "bg-black/60 border-white/40 text-gray-100"
            }`}
          >
            {t.text}
          </div>
        ))}
        {saveError && <div className="text-xs bg-red-950/90 text-red-200 px-2 py-1 rounded">{saveError}</div>}
      </div>

      <div className="absolute right-3 flex flex-col items-end gap-2" style={{ top: 178 }}>
        <MapClock game={game} serverOffset={serverOffset} />
        <button
          type="button"
          onClick={() => setFull((f) => !f)}
          className="px-3 py-1.5 rounded-full text-xs font-medium bg-black/45 backdrop-blur-md border border-white/15 text-white/90 hover:bg-black/60"
        >
          {full ? "Show feed" : "Full screen"}
        </button>
      </div>

      {nearT && !talkPeer && (
        <button
          type="button"
          onClick={() => setTalkTo(nearT.id)}
          className="absolute left-1/2 -translate-x-1/2 bottom-36 px-4 py-2 rounded-full bg-black/55 backdrop-blur-md border border-amber-300/60 text-white font-medium text-sm hover:bg-black/70"
        >
          Talk to {nearT.name}{me.ally_id === nearT.id ? " (ally)" : ""}
          {touch ? "" : <kbd className="ml-2 px-1.5 py-0.5 rounded bg-white/10 text-[11px] text-white/70">T</kbd>}
        </button>
      )}
      {talkPeer && (
        <TalkPanel
          gameId={game.id} me={me} peer={talkPeer} tributes={tributes} place="arena" talk={talk}
          loneWolves={game.twist === "lone_wolves"}
          onClose={() => setTalkTo(null)}
          onAttack={(id) => {
            toast(`⚔️ ${talkPeer.name} goes for you!`, "bad");
            hitTribute(id);
          }}
          onOffer={offerAlliance}
        />
      )}
      <IncomingTalk talk={talk} tributes={tributes} onOpen={setTalkTo} />

      {touch ? (
        <div className="absolute inset-0 pointer-events-none">
          <Joystick
            onMove={(x, y, s) => {
              input.current.mx = x;
              input.current.my = y;
              input.current.sprint = s;
            }}
          />
          <ActionPad
            right={{
              icon: <Icon name={selected ?? "fists"} size={28} />, label: useLabel, tone: "red",
              onPress: (d) => d && doUse(),
            }}
            left={{ icon: <Icon name="hit" size={28} />, label: "Hit", tone: "gold", onPress: (d) => d && doHit() }}
            top={{ icon: <Icon name="throw" size={22} />, label: "Throw", tone: "blue", onPress: (d) => d && doThrow(), disabled: !selected || !isWeapon(selected) }}
            bottom={{ icon: <Icon name="jump" size={22} />, label: "Jump", tone: "green", onPress: (d) => d && doJump() }}
          />
        </div>
      ) : (
        <div className="absolute bottom-[6.75rem] left-1/2 -translate-x-1/2 text-[11px] text-white/60 bg-black/35 backdrop-blur-sm rounded-full px-3 py-1 whitespace-nowrap pointer-events-none">
          WASD move · Shift sprint · J hit · K use · I throw · Space jump · T talk · 1–6 items
        </div>
      )}

      <InventoryBar
        slots={slots}
        selected={sel >= 0 ? String(sel) : null}
        onSelect={(k) => select(Number(k))}
        capacity={MAX_ITEMS}
        hint={hud.burning ? "You're on fire! Jump or run before your things burn!" : "Bare hands · walk over loot to pick it up"}
      />

      {!restored && <div className="absolute inset-0 bg-black flex items-center justify-center text-gray-400">Entering the arena…</div>}
    </div>
  );
}

function HudBar({ label, value, color }: { label: string; value: number; color: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div>
      <div className="flex justify-between text-[10px] uppercase tracking-wider text-white/60 leading-none mb-1">
        <span>{label}</span>
        <span className="tabular-nums text-white/80">{Math.round(v)}</span>
      </div>
      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
        <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${v}%`, background: color }} />
      </div>
    </div>
  );
}

function MapClock({ game, serverOffset }: { game: Game; serverOffset: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const ends = phaseEndsAt(game);
  if (!ends) return null;
  const left = Math.max(0, Math.round((ends - (now + serverOffset)) / 1000));
  return (
    <div className="px-3 py-1.5 rounded-full text-xs font-medium bg-black/45 backdrop-blur-md border border-white/15 text-white/90 tabular-nums pointer-events-none">
      <span className="text-amber-200">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span> {game.phase === "night" ? "to dawn" : "to nightfall"}
    </div>
  );
}
