"use client";

// The arena you actually walk around in. Move with the joystick (hold it
// to sprint), pick things up by walking over them, break open crates, throw
// things, jump over fires, and chase down other tributes. Everything you do
// is saved to the server as you go; when the host ends the round, the round
// is settled from what you did here.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { submitExplore } from "@/lib/server/actions";
import { createRng } from "@/lib/engine/rng";
import { sfx } from "@/lib/sfx";
import {
  ARENA_R, CENTER, HORN_R, MAX_ITEMS, OUTER_ZONES, WORLD,
  buildWorld, emptyReport, hashString, parseReport, pointIn, zoneAt,
  type ExploreReport, type Spawn,
} from "@/lib/explore/world";
import {
  DISTRICT_COLORS, ITEMS, ZONES, phaseLabel,
  type Game, type ItemId, type Tribute, type WeaponId, type Zone,
} from "@/lib/game";
import {
  ActionPad, InventoryBar, Joystick, LandscapeGate, SPRINT_AFTER_MS, useIsTouch,
} from "@/components/controls/touch-controls";

type Props = { game: Game; me: Tribute; tributes: Tribute[] };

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

// The same scenery for every player in a game.
function buildScenery(gameId: string) {
  const rng = createRng(hashString(`scenery:${gameId}`));
  const obstacles: Obstacle[] = [];
  const decor: Decor[] = [];
  const river: { x: number; y: number }[] = [];
  const ri = OUTER_ZONES.indexOf("river");
  const base = (ri + 0.5) * ((Math.PI * 2) / OUTER_ZONES.length);
  for (let r = HORN_R - 20; r <= ARENA_R + 40; r += 40) {
    const a = base + Math.sin(r / 140) * 0.16;
    river.push({ x: CENTER + Math.cos(a) * r, y: CENTER + Math.sin(a) * r });
  }
  const nearRiver = (x: number, y: number) => river.some((p) => dist(p.x, p.y, x, y) < 70);
  const place = (zone: Zone, n: number, fn: (p: { x: number; y: number }) => void) => {
    for (let i = 0; i < n; i++) {
      const p = pointIn(zone, rng, 30);
      if (!nearRiver(p.x, p.y)) fn(p);
    }
  };
  place("forest", 140, (p) => obstacles.push({ ...p, r: 16 + rng.int(0, 14), kind: "tree" }));
  place("river", 25, (p) => obstacles.push({ ...p, r: 14 + rng.int(0, 8), kind: "tree" }));
  place("cliffs", 70, (p) => obstacles.push({ ...p, r: 18 + rng.int(0, 22), kind: "rock" }));
  place("swamp", 30, (p) => obstacles.push({ ...p, r: 10 + rng.int(0, 6), kind: "deadtree" }));
  place("meadow", 10, (p) => obstacles.push({ ...p, r: 14 + rng.int(0, 6), kind: "rock" }));
  place("meadow", 260, (p) => decor.push({ ...p, kind: rng.chance(0.5) ? "flower" : "grass", s: 2 + rng.next() * 3, c: rng.pick(["#fde047", "#f9a8d4", "#ffffff", "#c4b5fd"]) }));
  place("swamp", 60, (p) => decor.push({ ...p, kind: "puddle", s: 20 + rng.next() * 40, c: "#1c2a24" }));
  place("forest", 120, (p) => decor.push({ ...p, kind: "grass", s: 2 + rng.next() * 2, c: "#2f6b3a" }));
  place("cliffs", 140, (p) => decor.push({ ...p, kind: "pebble", s: 2 + rng.next() * 3, c: "#8b847c" }));
  place("cornucopia", 30, (p) => decor.push({ ...p, kind: "pebble", s: 2 + rng.next() * 2, c: "#a8946a" }));
  for (const p of river) for (let k = 0; k < 2; k++) {
    decor.push({ x: p.x + rng.int(-70, 70), y: p.y + rng.int(-70, 70), kind: "reed", s: 6 + rng.next() * 6, c: "#4d7c3a" });
  }
  // Keep the horn and its ring clear.
  const clear = obstacles.filter((o) => dist(o.x, o.y, CENTER, CENTER) > HORN_R + 70);
  return { obstacles: clear, decor, river };
}

export default function ExploreMap({ game, me, tributes }: Props) {
  const touch = useIsTouch();
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  // Rebuild only when the round changes, not on every live update.
  const worldKey = JSON.stringify([game.id, game.day, game.phase, game.twist, game.arena_event, game.closed_zones, me.id, me.district, me.location]);
  const world = useMemo(() => buildWorld(game, me), [worldKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const scenery = useMemo(() => buildScenery(game.id), [game.id]);
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (touch) queueMicrotask(() => setFull(true));
  }, [touch]);

  // ---- the player's round so far (React state for the HUD, refs for the loop)
  const report = useRef<ExploreReport>(emptyReport(world.start));
  // ---- live state for the game loop
  const player = useRef({
    x: world.start.x, y: world.start.y, fx: 1, fy: 0, z: 0, jumpT: 0, stamina: 100,
    swingT: 0, swingReach: 46, hp: me.health, hunger: me.hunger, hurtAcc: 0, burnAcc: 0, dead: false,
  });
  const input = useRef({ mx: 0, my: 0, sprint: false, keys: new Set<string>(), keyHeldSince: null as number | null });
  const drops = useRef<Drop[]>([]);
  const shots = useRef<Shot[]>([]);
  const crates = useRef(new Map<string, number>()); // spawn id -> hits taken
  const snares = useRef<{ x: number; y: number }[]>([]);
  const embers = useRef<{ x: number; y: number; vy: number; life: number }[]>([]);
  const gongAt = useRef<number | null>(null);

  const [inv, setInv] = useState<ItemId[]>(me.inventory);
  const invRef = useRef<ItemId[]>(me.inventory);
  const [sel, setSel] = useState<number>(-1);
  const selRef = useRef(-1);
  const [hud, setHud] = useState({ hp: me.health, hunger: me.hunger, stamina: 100, zone: (me.location ?? "cornucopia") as Zone, near: null as string | null, burning: false, cloak: false, target: null as string | null, ally: null as string | null });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [done, setDone] = useState(false);
  const [restored, setRestored] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const others = useMemo(
    () => tributes.filter((t) => t.alive && t.id !== me.id).map((t) => {
      const rng = createRng(hashString(`${t.id}:${game.day}:${game.phase}`));
      const home = game.phase === "bloodbath"
        ? (() => {
            const a = ((t.district - 1) / 12) * Math.PI * 2 + rng.next() * 0.3;
            return { x: CENTER + Math.cos(a) * (HORN_R + 40), y: CENTER + Math.sin(a) * (HORN_R + 40) };
          })()
        : pointIn((t.location ?? "cornucopia") as Zone, rng, 100);
      return { t, home, phase: rng.next() * Math.PI * 2, speed: 0.15 + rng.next() * 0.25, radius: 30 + rng.next() * 70 };
    }),
    [tributes, me.id, game.day, game.phase],
  );
  const othersPos = useRef(new Map<string, { x: number; y: number }>());

  const toast = useCallback((text: string, tone: Toast["tone"] = "info") => {
    const id = Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2600);
  }, []);

  // ---- saving
  const dirty = useRef(false);
  const saving = useRef(false);
  const save = useCallback(async () => {
    if (saving.current || !dirty.current) return;
    saving.current = true;
    dirty.current = false;
    const r = await submitExplore(game.id, JSON.stringify(report.current)).catch(() => ({ ok: false as const, error: "Couldn't reach the server." }));
    saving.current = false;
    setSaveError(r.ok ? null : r.error);
  }, [game.id]);
  const markDirty = useCallback(() => {
    dirty.current = true;
  }, []);
  useEffect(() => {
    const id = setInterval(() => void save(), 2500);
    return () => clearInterval(id);
  }, [save]);

  const setInventory = useCallback((next: ItemId[]) => {
    invRef.current = next;
    setInv(next);
    if (selRef.current >= next.length) {
      selRef.current = next.length - 1;
      setSel(next.length - 1);
    }
  }, []);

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
          const byId = new Map(world.spawns.map((s) => [s.id, s]));
          const next = [...me.inventory];
          for (const id of r.picked) {
            const s = byId.get(id);
            if (s && s.kind !== "berries") next.push(s.kind);
          }
          for (const i of [...r.used, ...r.lost]) {
            const k = next.indexOf(i);
            if (k >= 0) next.splice(k, 1);
          }
          setInventory(next.slice(0, MAX_ITEMS));
          setDone(r.done);
          player.current.x = r.x;
          player.current.y = r.y;
        }
        setRestored(true);
      });
    return () => {
      cancelled = true;
    };
    // Restore once per round.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.id, game.day, game.phase]);


  // Reset when a new round starts.
  useEffect(() => {
    report.current = emptyReport(world.start);
    Object.assign(player.current, { x: world.start.x, y: world.start.y, hp: me.health, hunger: me.hunger, dead: false });
    drops.current = [];
    shots.current = [];
    crates.current = new Map();
    snares.current = [];
    gongAt.current = game.phase === "bloodbath" ? performance.now() : null;
    queueMicrotask(() => {
      setInventory(me.inventory);
      setDone(false);
    });
    // A new world means a new round.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world]);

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

  const hitTribute = useCallback((id: string, how: string) => {
    if (report.current.target === id) return;
    const t = tributes.find((x) => x.id === id);
    if (!t) return;
    report.current.target = id;
    report.current.ally = null;
    markDirty();
    sfx.hit(true);
    toast(`⚔️ You ${how} ${t.name}! You'll fight when the round ends.`, "bad");
  }, [tributes, markDirty, toast]);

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
      if (dist(pos.x, pos.y, hx, hy) < reach * 0.6 + 22) {
        hitTribute(id, how);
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

  const select = useCallback((i: number) => {
    const next = selRef.current === i ? -1 : i;
    selRef.current = next;
    setSel(next);
  }, []);

  const offerAlliance = useCallback((id: string) => {
    const t = tributes.find((x) => x.id === id);
    if (!t) return;
    report.current.ally = id;
    report.current.target = null;
    markDirty();
    toast(`🤝 You whistled to ${t.name}. If they're looking for allies too, you'll team up.`, "good");
  }, [tributes, markDirty, toast]);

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
    if (!cv) return;
    const ctx = cv.getContext("2d")!;
    let raf = 0;
    let last = performance.now();
    let hudTick = 0;
    let lastSent = { x: report.current.x, y: report.current.y };

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = cv.getBoundingClientRect();
      cv.width = Math.round(r.width * dpr);
      cv.height = Math.round(r.height * dpr);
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
      const mag = Math.min(1, Math.hypot(mx, my));
      if (!p.dead && !frozen && mag > 0.1) {
        p.fx = mx / (Math.hypot(mx, my) || 1);
        p.fy = my / (Math.hypot(mx, my) || 1);
        const canSprint = sprint && p.stamina > 2;
        let speed = WALK * (0.4 + 0.6 * mag) * (canSprint ? SPRINT : 1) * (1 + (me.speed - 3) * 0.06);
        if (inRiver(p.x, p.y) && p.z <= 0) speed *= 0.5;
        if (canSprint) p.stamina = Math.max(0, p.stamina - 22 * dt);
        const n = collide(p.x + p.fx * speed * dt * mag, p.y + p.fy * speed * dt * mag);
        p.x = n.x;
        p.y = n.y;
        if (!canSprint) p.stamina = Math.min(100, p.stamina + 10 * dt);
      } else {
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
            p.hunger = Math.max(0, p.hunger - 12);
            markDirty();
            sfx.chime();
            toast("🫐 A handful of berries. A little less hungry.", "good");
            continue;
          }
          if (invRef.current.length >= MAX_ITEMS) {
            if (hudTick % 40 === 0) toast("🎒 Your inventory is full. Throw something away first.", "bad");
            continue;
          }
          r.picked.push(s.id);
          markDirty();
          sfx.chime();
          setInventory([...invRef.current, s.kind]);
          toast(`+ ${ITEMS[s.kind].emoji} ${ITEMS[s.kind].name}`, "good");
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
            if (dist(pos.x, pos.y, d.x, d.y) < 34) {
              hitTribute(id, d.item === "spear" ? "speared" : `hurled your ${ITEMS[d.item].name.toLowerCase()} at`);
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
          if (dist(pos.x, pos.y, s.x, s.y) < 26) {
            hitTribute(id, "shot an arrow at");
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
          toast("💀 You collapsed. The round will end without you.", "bad");
        }
      }

      // where everyone else is
      const tsec = now / 1000;
      for (const o of others) {
        const a = o.phase + tsec * o.speed;
        othersPos.current.set(o.t.id, {
          x: o.home.x + Math.cos(a) * o.radius,
          y: o.home.y + Math.sin(a * 1.3) * o.radius * 0.6,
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

      draw(ctx, cv, now, burning, frozen);

      // HUD at ~10 fps
      if (++hudTick % 6 === 0) {
        let near: string | null = null;
        for (const [id, pos] of othersPos.current) {
          if (dist(pos.x, pos.y, p.x, p.y) < 110) {
            near = id;
            break;
          }
        }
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
      const camX = p.x - W / 2 / scale;
      const camY = p.y - H / 2 / scale;
      const vw = W / scale;
      const vh = H / scale;
      const vis = (x: number, y: number, pad = 80) => x > camX - pad && x < camX + vw + pad && y > camY - pad && y < camY + vh + pad;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = "#0b0f0c";
      c.fillRect(0, 0, W, H);
      c.setTransform(scale, 0, 0, scale, -camX * scale, -camY * scale);

      // ground: one wedge per zone
      const sector = (Math.PI * 2) / OUTER_ZONES.length;
      OUTER_ZONES.forEach((z, i) => {
        c.beginPath();
        c.moveTo(CENTER, CENTER);
        c.arc(CENTER, CENTER, ARENA_R, i * sector, (i + 1) * sector);
        c.closePath();
        c.fillStyle = ZONE_GROUND[z];
        c.fill();
      });
      c.beginPath();
      c.arc(CENTER, CENTER, HORN_R, 0, Math.PI * 2);
      c.fillStyle = ZONE_GROUND.cornucopia;
      c.fill();
      // ring of podiums
      c.strokeStyle = "rgba(255,255,255,0.12)";
      c.lineWidth = 6;
      c.beginPath();
      c.arc(CENTER, CENTER, HORN_R + 40, 0, Math.PI * 2);
      c.stroke();
      for (let d = 0; d < 12; d++) {
        const a = (d / 12) * Math.PI * 2 + 0.15;
        c.fillStyle = "#9ca3af";
        c.beginPath();
        c.arc(CENTER + Math.cos(a) * (HORN_R + 40), CENTER + Math.sin(a) * (HORN_R + 40), 11, 0, Math.PI * 2);
        c.fill();
      }
      // closed zones
      for (const z of world.closed) {
        const i = OUTER_ZONES.indexOf(z);
        if (i < 0) continue;
        c.beginPath();
        c.moveTo(CENTER, CENTER);
        c.arc(CENTER, CENTER, ARENA_R, i * sector, (i + 1) * sector);
        c.closePath();
        c.fillStyle = `rgba(220,38,38,${0.25 + Math.sin(now / 300) * 0.08})`;
        c.fill();
      }

      // river
      c.lineCap = "round";
      c.lineJoin = "round";
      c.strokeStyle = "#1e5a8a";
      c.lineWidth = 92;
      c.beginPath();
      scenery.river.forEach((pt, i) => (i ? c.lineTo(pt.x, pt.y) : c.moveTo(pt.x, pt.y)));
      c.stroke();
      c.strokeStyle = "#2b78b5";
      c.lineWidth = 64;
      c.stroke();
      c.strokeStyle = "rgba(255,255,255,0.18)";
      c.lineWidth = 2;
      c.setLineDash([14, 22]);
      c.lineDashOffset = -now / 40;
      c.stroke();
      c.setLineDash([]);

      // decor
      for (const d of scenery.decor) {
        if (!vis(d.x, d.y)) continue;
        c.fillStyle = d.c;
        if (d.kind === "puddle") {
          c.beginPath();
          c.ellipse(d.x, d.y, d.s, d.s * 0.6, 0, 0, Math.PI * 2);
          c.fill();
        } else if (d.kind === "reed" || d.kind === "grass") {
          c.fillRect(d.x, d.y - d.s, 2, d.s);
          c.fillRect(d.x + 3, d.y - d.s * 0.8, 2, d.s * 0.8);
        } else {
          c.beginPath();
          c.arc(d.x, d.y, d.s, 0, Math.PI * 2);
          c.fill();
        }
      }

      // the horn
      c.save();
      c.translate(CENTER, CENTER);
      c.rotate(-0.5);
      const grad = c.createLinearGradient(-90, -40, 90, 40);
      grad.addColorStop(0, "#fde68a");
      grad.addColorStop(0.5, "#d4a017");
      grad.addColorStop(1, "#7c5a0a");
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(-110, -55);
      c.quadraticCurveTo(40, -70, 110, -6);
      c.quadraticCurveTo(40, 30, -110, 55);
      c.closePath();
      c.fill();
      c.fillStyle = "#1c1917";
      c.beginPath();
      c.ellipse(-110, 0, 18, 55, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();

      // snares
      for (const s of snares.current) {
        c.strokeStyle = "#d6d3d1";
        c.lineWidth = 2;
        c.beginPath();
        c.arc(s.x, s.y, 10, 0, Math.PI * 2);
        c.stroke();
      }

      // hazards
      for (const h of world.hazards) {
        if (!vis(h.x, h.y, h.r + 40)) continue;
        if (h.kind === "fire") {
          const g = c.createRadialGradient(h.x, h.y, 4, h.x, h.y, h.r * 1.5);
          g.addColorStop(0, "rgba(255,240,180,0.95)");
          g.addColorStop(0.35, "rgba(251,146,60,0.85)");
          g.addColorStop(0.7, "rgba(220,38,38,0.45)");
          g.addColorStop(1, "rgba(220,38,38,0)");
          c.fillStyle = g;
          c.beginPath();
          c.arc(h.x, h.y, h.r * 1.5, 0, Math.PI * 2);
          c.fill();
          for (let f = 0; f < 6; f++) {
            const a = (f / 6) * Math.PI * 2 + now / 900;
            const fl = Math.sin(now / 90 + f * 1.7) * 6;
            c.fillStyle = f % 2 ? "rgba(253,224,71,0.9)" : "rgba(249,115,22,0.9)";
            c.beginPath();
            const fx = h.x + Math.cos(a) * h.r * 0.45;
            const fy = h.y + Math.sin(a) * h.r * 0.45;
            c.moveTo(fx - 8, fy + 6);
            c.quadraticCurveTo(fx, fy - 26 - fl, fx + 8, fy + 6);
            c.fill();
          }
        } else {
          const wob = Math.sin(now / 700 + h.x) * 8;
          c.fillStyle = "rgba(163,230,53,0.22)";
          c.beginPath();
          c.arc(h.x + wob, h.y, h.r, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = "rgba(190,242,100,0.15)";
          c.beginPath();
          c.arc(h.x - wob, h.y + 10, h.r * 0.7, 0, Math.PI * 2);
          c.fill();
        }
      }
      for (const e of embers.current) {
        c.fillStyle = `rgba(253,186,116,${e.life})`;
        c.fillRect(e.x, e.y, 3, 3);
      }

      // loot
      const picked = new Set(report.current.picked);
      c.textAlign = "center";
      c.textBaseline = "middle";
      for (const s of world.spawns) {
        if (picked.has(s.id) || !vis(s.x, s.y)) continue;
        const bob = Math.sin(now / 300 + s.x) * 3;
        if (s.crate && (crates.current.get(s.id) ?? 0) < 3) {
          const hits = crates.current.get(s.id) ?? 0;
          c.fillStyle = "#7c4a1e";
          c.fillRect(s.x - 18, s.y - 18, 36, 36);
          c.strokeStyle = "#3f2410";
          c.lineWidth = 3;
          c.strokeRect(s.x - 18, s.y - 18, 36, 36);
          c.beginPath();
          c.moveTo(s.x - 18, s.y - 18);
          c.lineTo(s.x + 18, s.y + 18);
          c.moveTo(s.x + 18, s.y - 18);
          c.lineTo(s.x - 18, s.y + 18);
          c.stroke();
          if (hits) {
            c.strokeStyle = "#fde68a";
            c.lineWidth = 2;
            c.beginPath();
            c.moveTo(s.x - 6, s.y - 18);
            c.lineTo(s.x + 2, s.y - 2);
            if (hits > 1) c.lineTo(s.x - 4, s.y + 12);
            c.stroke();
          }
          continue;
        }
        c.fillStyle = "rgba(253,230,138,0.25)";
        c.beginPath();
        c.arc(s.x, s.y + bob, 20, 0, Math.PI * 2);
        c.fill();
        c.font = "26px serif";
        c.fillText(s.kind === "berries" ? "🫐" : ITEMS[s.kind].emoji, s.x, s.y + bob);
      }
      for (const d of drops.current) {
        const arc = d.landed ? 0 : Math.sin(d.t * Math.PI) * 50;
        c.font = "24px serif";
        c.fillText(ITEMS[d.item].emoji, d.x, d.y - arc);
      }
      for (const s of shots.current) {
        c.strokeStyle = "#f5e6c8";
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(s.x, s.y);
        c.lineTo(s.x - s.vx * 0.04, s.y - s.vy * 0.04);
        c.stroke();
      }

      // obstacles (drawn above loot)
      for (const o of scenery.obstacles) {
        if (!vis(o.x, o.y, o.r + 20)) continue;
        if (o.kind === "tree") {
          c.fillStyle = "rgba(0,0,0,0.3)";
          c.beginPath();
          c.arc(o.x + 6, o.y + 8, o.r, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = "#14532d";
          c.beginPath();
          c.arc(o.x, o.y, o.r, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = "#166534";
          c.beginPath();
          c.arc(o.x - o.r * 0.25, o.y - o.r * 0.25, o.r * 0.6, 0, Math.PI * 2);
          c.fill();
        } else if (o.kind === "rock") {
          c.fillStyle = "#57534e";
          c.beginPath();
          c.arc(o.x, o.y, o.r, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = "#78716c";
          c.beginPath();
          c.arc(o.x - o.r * 0.3, o.y - o.r * 0.3, o.r * 0.5, 0, Math.PI * 2);
          c.fill();
        } else {
          c.strokeStyle = "#3f3a2e";
          c.lineWidth = 4;
          c.beginPath();
          c.moveTo(o.x, o.y + o.r);
          c.lineTo(o.x, o.y - o.r * 1.6);
          c.moveTo(o.x, o.y - o.r * 0.5);
          c.lineTo(o.x + o.r, o.y - o.r * 1.3);
          c.stroke();
        }
      }

      // other tributes
      const target = report.current.target;
      for (const o of others) {
        const pos = othersPos.current.get(o.t.id);
        if (!pos || !vis(pos.x, pos.y)) continue;
        const ally = me.ally_id === o.t.id;
        const col = DISTRICT_COLORS[(o.t.district - 1) % DISTRICT_COLORS.length];
        c.fillStyle = "rgba(0,0,0,0.35)";
        c.beginPath();
        c.ellipse(pos.x, pos.y + 14, 14, 6, 0, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = col;
        c.beginPath();
        c.arc(pos.x, pos.y, 14, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = ally ? "#34d399" : target === o.t.id ? "#ef4444" : "rgba(0,0,0,0.6)";
        c.lineWidth = ally || target === o.t.id ? 4 : 2;
        c.stroke();
        c.font = "bold 12px system-ui, sans-serif";
        c.fillStyle = ally ? "#6ee7b7" : "#ffffff";
        c.fillText(`${o.t.name}${ally ? " 🤝" : ""}`, pos.x, pos.y - 26);
        if (target === o.t.id) {
          c.strokeStyle = "#ef4444";
          c.lineWidth = 2;
          c.beginPath();
          c.arc(pos.x, pos.y, 22 + Math.sin(now / 150) * 3, 0, Math.PI * 2);
          c.stroke();
        }
      }

      // you
      const col = DISTRICT_COLORS[(me.district - 1) % DISTRICT_COLORS.length];
      c.fillStyle = "rgba(0,0,0,0.4)";
      c.beginPath();
      c.ellipse(p.x, p.y + 15, 15 - p.z * 0.2, 6, 0, 0, Math.PI * 2);
      c.fill();
      const py = p.y - p.z;
      if (report.current.cloak) c.globalAlpha = 0.6;
      c.fillStyle = p.dead ? "#52525b" : col;
      c.beginPath();
      c.arc(p.x, py, 16 + p.z * 0.12, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = burning ? "#f97316" : "#ffffff";
      c.lineWidth = 3;
      c.stroke();
      c.globalAlpha = 1;
      // facing + held item
      const held = invRef.current[selRef.current];
      const hx = p.x + p.fx * 22;
      const hy = py + p.fy * 22;
      c.font = "18px serif";
      c.fillText(held ? ITEMS[held].emoji : "✊", hx, hy);
      if (p.swingT > 0) {
        const a = Math.atan2(p.fy, p.fx);
        const prog = 1 - p.swingT / 0.25;
        c.strokeStyle = `rgba(255,255,255,${0.8 - prog * 0.6})`;
        c.lineWidth = 5;
        c.beginPath();
        c.arc(p.x, py, p.swingReach * 0.8, a - 0.9 + prog * 0.6, a + 0.3 + prog * 0.6);
        c.stroke();
      }
      c.font = "bold 12px system-ui, sans-serif";
      c.fillStyle = "#fde68a";
      c.fillText("YOU", p.x, py - 28);

      // force field at the edge
      c.strokeStyle = `rgba(147,197,253,${0.4 + Math.sin(now / 400) * 0.15})`;
      c.lineWidth = 10;
      c.beginPath();
      c.arc(CENTER, CENTER, ARENA_R, 0, Math.PI * 2);
      c.stroke();

      // screen space from here
      c.setTransform(1, 0, 0, 1, 0, 0);

      // night: darkness with a circle of light around you, fires glow through
      if (world.night) {
        const sx = W / 2;
        const sy = H / 2 - p.z * scale;
        const g = c.createRadialGradient(sx, sy, 60 * scale, sx, sy, 300 * scale);
        g.addColorStop(0, "rgba(5,8,25,0)");
        g.addColorStop(1, "rgba(5,8,25,0.86)");
        c.fillStyle = g;
        c.fillRect(0, 0, W, H);
        c.globalCompositeOperation = "lighter";
        for (const h of world.hazards) {
          if (h.kind !== "fire" || !vis(h.x, h.y, 300)) continue;
          const fx = (h.x - camX) * scale;
          const fy = (h.y - camY) * scale;
          const fg = c.createRadialGradient(fx, fy, 0, fx, fy, h.r * 3 * scale);
          fg.addColorStop(0, "rgba(251,146,60,0.35)");
          fg.addColorStop(1, "rgba(251,146,60,0)");
          c.fillStyle = fg;
          c.fillRect(fx - h.r * 3 * scale, fy - h.r * 3 * scale, h.r * 6 * scale, h.r * 6 * scale);
        }
        c.globalCompositeOperation = "source-over";
      }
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
  const canAlly = nearT && game.twist !== "lone_wolves" && !me.ally_id && hud.ally !== nearT.id && hud.target !== nearT.id;
  const useLabel = !selected || isWeapon(selected)
    ? (selected === "bow" ? "Shoot" : "Weapon")
    : selected === "cloak" ? (hud.cloak ? "Remove" : "Wear") : selected === "snare" ? "Set" : selected === "medkit" ? "Heal" : selected === "water" ? "Drink" : "Eat";

  const slots = inv.map((item, i) => ({
    key: String(i),
    emoji: ITEMS[item].emoji,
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
      <canvas ref={canvas} className="absolute inset-0 w-full h-full" />
      <LandscapeGate active={touch && full} />

      {/* HUD */}
      <div className="absolute top-2 left-2 flex flex-col gap-1 pointer-events-none w-44 sm:w-52">
        <div className="text-[11px] uppercase tracking-widest text-amber-300 font-bold drop-shadow">
          {phaseLabel(game.phase, game.day)} · {ZONES[hud.zone].name}
          {world.eventZones.includes(hud.zone) && world.eventTitle ? ` · ⚠️ ${world.eventTitle}` : ""}
        </div>
        <HudBar icon="❤️" value={hud.hp} color={hud.hp > 60 ? "#22c55e" : hud.hp > 30 ? "#eab308" : "#ef4444"} />
        <HudBar icon="🍖" value={100 - hud.hunger} color="#f59e0b" />
        <HudBar icon="⚡" value={hud.stamina} color="#38bdf8" />
      </div>

      <div className="absolute top-2 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 pointer-events-none w-[min(90%,26rem)] mt-16 sm:mt-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`text-sm font-semibold px-3 py-1.5 rounded-xl shadow-lg animate-[fade-up_0.3s_ease-out] text-center ${
              t.tone === "good" ? "bg-emerald-900/90 text-emerald-100" : t.tone === "bad" ? "bg-red-900/90 text-red-100" : "bg-zinc-900/90 text-gray-100"
            }`}
          >
            {t.text}
          </div>
        ))}
        {saveError && <div className="text-xs bg-red-950/90 text-red-200 px-2 py-1 rounded">{saveError}</div>}
      </div>

      <div className="absolute right-2 flex flex-col items-end gap-2" style={{ top: 172 }}>
        <button
          type="button"
          onClick={() => {
            const d = !done;
            setDone(d);
            report.current.done = d;
            markDirty();
            void save();
          }}
          className={`px-3 py-1.5 rounded-full text-xs font-bold border-2 ${
            done ? "bg-emerald-600 border-emerald-300 text-white" : "bg-black/60 border-white/30 text-white"
          }`}
        >
          {done ? "✓ Ready" : "I'm done"}
        </button>
        <button
          type="button"
          onClick={() => setFull((f) => !f)}
          className="px-3 py-1.5 rounded-full text-xs font-bold bg-black/60 border-2 border-white/30 text-white"
        >
          {full ? "📜 Feed" : "⛶ Full screen"}
        </button>
      </div>

      {canAlly && nearT && (
        <button
          type="button"
          onClick={() => offerAlliance(nearT.id)}
          className="absolute left-1/2 -translate-x-1/2 bottom-36 px-4 py-2 rounded-full bg-emerald-700/90 border-2 border-emerald-300 text-white font-bold text-sm"
        >
          🤝 Ask {nearT.name} to be allies
        </button>
      )}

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
              icon: selected ? ITEMS[selected].emoji : "✊", label: useLabel, tone: "red",
              onPress: (d) => d && doUse(),
            }}
            left={{ icon: "👊", label: "Hit", tone: "gold", onPress: (d) => d && doHit() }}
            top={{ icon: selected && isWeapon(selected) ? ITEMS[selected].emoji : "🎯", label: "Throw", tone: "blue", onPress: (d) => d && doThrow(), disabled: !selected || !isWeapon(selected) }}
            bottom={{ icon: "⤴️", label: "Jump", tone: "green", onPress: (d) => d && doJump() }}
          />
        </div>
      ) : (
        <div className="absolute bottom-[5.5rem] left-1/2 -translate-x-1/2 text-[11px] text-white/70 bg-black/50 rounded-full px-3 py-1 whitespace-nowrap pointer-events-none">
          Move WASD · Sprint Shift (or keep moving) · Hit J · Use K · Throw I · Jump Space · Items 1-6
        </div>
      )}

      <InventoryBar
        slots={slots}
        selected={sel >= 0 ? String(sel) : null}
        onSelect={(k) => select(Number(k))}
        capacity={MAX_ITEMS}
        hint={hud.burning ? "🔥 You're on fire! Jump or run before your things burn!" : "Tap an item to select it · walk over loot to pick it up"}
      />

      {!restored && <div className="absolute inset-0 bg-black flex items-center justify-center text-gray-400">Entering the arena…</div>}
    </div>
  );
}

function HudBar({ icon, value, color }: { icon: string; value: number; color: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-xs w-4">{icon}</span>
      <div className="flex-1 h-2.5 rounded-full bg-black/60 border border-white/20 overflow-hidden">
        <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
      </div>
    </div>
  );
}
