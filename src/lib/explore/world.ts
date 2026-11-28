// The walkable arena map. Each round every player gets their own copy of
// the arena with loot, fires and hazards placed from a seed, so the browser
// (which you play on) and the server (which checks what you did) build the
// exact same world.

import { ITEMS, POISON_DAMAGE, type Game, type ItemId, type Tribute, type WeaponId, type Zone } from "@/lib/game";
import { createRng, type Rng } from "@/lib/engine/rng";
import { arenaTheme } from "./themes";

export const WORLD = 2400;
export const CENTER = WORLD / 2;
export const ARENA_R = 1150;
export const HORN_R = 280;
export const MAX_ITEMS = 6;
export const OUTER_ZONES: Zone[] = ["forest", "river", "cliffs", "meadow", "swamp"];
const SECTOR = (Math.PI * 2) / OUTER_ZONES.length;

export type SpawnKind = ItemId | "berries";
// poison: nightlock berries, or rations that went bad. They look the same.
export type Spawn = { id: string; kind: SpawnKind; x: number; y: number; crate: boolean; poison: boolean };

// The item you get for picking up a spawn (poisoned food becomes "tainted").
export function spawnItem(s: Spawn): ItemId | null {
  if (s.kind === "berries") return null;
  return s.kind === "food" && s.poison ? "tainted" : s.kind;
}
export type Hazard = { id: string; kind: "fire" | "fog"; x: number; y: number; r: number };
export type WorldSpec = {
  spawns: Spawn[];
  hazards: Hazard[];
  start: { x: number; y: number };
  night: boolean;
  eventZones: Zone[];
  eventTitle: string | null;
  closed: Zone[];
};

// What a player did this round. Sent to the server as they play.
export type ExploreReport = {
  v: 1;
  x: number;
  y: number;
  picked: string[]; // spawn ids picked up (or eaten, for berries)
  used: ItemId[]; // supplies eaten / drunk / applied / set
  lost: ItemId[]; // thrown away or burned
  burned: ItemId[]; // subset of lost: burned in a fire (for the story)
  hurt: number; // damage taken from fire and hazards
  target: string | null; // tribute you attacked
  ally: string | null; // tribute you offered an alliance
  cloak: boolean; // wearing the camouflage cloak
  done: boolean; // finished for this round
  held?: ItemId | null; // the item selected in your hand (a fight starts with it)
};

export function emptyReport(start: { x: number; y: number }): ExploreReport {
  return {
    v: 1, x: start.x, y: start.y, picked: [], used: [], lost: [], burned: [],
    hurt: 0, target: null, ally: null, cloak: false, done: false, held: null,
  };
}

export function hashString(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function zoneAt(x: number, y: number): Zone {
  const dx = x - CENTER;
  const dy = y - CENTER;
  if (Math.hypot(dx, dy) < HORN_R) return "cornucopia";
  let a = Math.atan2(dy, dx);
  if (a < 0) a += Math.PI * 2;
  return OUTER_ZONES[Math.min(OUTER_ZONES.length - 1, Math.floor(a / SECTOR))];
}

export function zoneCenter(zone: Zone) {
  if (zone === "cornucopia") return { x: CENTER, y: CENTER };
  const i = OUTER_ZONES.indexOf(zone);
  const a = (i + 0.5) * SECTOR;
  const r = (HORN_R + ARENA_R) / 2;
  return { x: CENTER + Math.cos(a) * r, y: CENTER + Math.sin(a) * r };
}

export function pointIn(zone: Zone, rng: Rng, pad = 60) {
  if (zone === "cornucopia") {
    const a = rng.next() * Math.PI * 2;
    const r = 70 + rng.next() * (HORN_R - 70 - pad / 2);
    return { x: CENTER + Math.cos(a) * r, y: CENTER + Math.sin(a) * r };
  }
  const i = OUTER_ZONES.indexOf(zone);
  const a = (i + 0.08 + rng.next() * 0.84) * SECTOR;
  const r = HORN_R + pad + rng.next() * (ARENA_R - HORN_R - pad * 2);
  return { x: CENTER + Math.cos(a) * r, y: CENTER + Math.sin(a) * r };
}

const ZONE_LOOT: Record<Zone, SpawnKind[]> = {
  cornucopia: ["knives", "spear", "bow", "axe", "food", "water", "medkit", "cloak", "snare", "food"],
  forest: ["berries", "food", "snare", "berries", "knives"],
  river: ["water", "water", "food", "spear"],
  cliffs: ["axe", "medkit", "water", "cloak"],
  meadow: ["berries", "berries", "berries", "food", "bow"],
  swamp: ["medkit", "medkit", "snare", "berries"],
};

const FIRE_EVENTS = new Set(["Wildfire"]);

function isFeast(game: Pick<Game, "phase" | "twist" | "day">) {
  if (game.phase !== "day") return false;
  if (game.twist === "daily_feast") return game.day >= 2;
  return game.day === 3;
}

type WorldGame = Pick<Game, "id" | "day" | "phase" | "twist" | "arena_event" | "closed_zones">;
type WorldTribute = Pick<Tribute, "id" | "district" | "location">;

export function buildWorld(game: WorldGame, t: WorldTribute): WorldSpec {
  const rng = createRng(hashString(`${game.id}:${t.id}:${game.day}:${game.phase}`));
  const theme = arenaTheme(game.id);
  const night = game.phase === "night";
  const bloodbath = game.phase === "bloodbath";
  const spawns: Spawn[] = [];
  const hazards: Hazard[] = [];
  const closed = game.closed_zones ?? [];
  const eventZones = game.arena_event?.zones ?? [];
  let n = 0;
  const add = (kind: SpawnKind, p: { x: number; y: number }, crate = false) => {
    const poison = (kind === "berries" || (kind === "food" && !crate)) && rng.chance(theme.poison);
    spawns.push({ id: `s${n++}`, kind, x: Math.round(p.x), y: Math.round(p.y), crate, poison });
  };

  // Loot
  if (bloodbath) {
    // The horn is piled high; the further out, the less there is.
    for (let i = 0; i < 16; i++) {
      add(rng.pick(ZONE_LOOT.cornucopia), pointIn("cornucopia", rng), i % 3 === 0);
    }
    for (const z of OUTER_ZONES) for (let i = 0; i < 2; i++) add(rng.pick(ZONE_LOOT[z]), pointIn(z, rng));
  } else {
    for (const z of [...OUTER_ZONES, "cornucopia" as Zone]) {
      if (closed.includes(z)) continue;
      const count = (z === "cornucopia" ? 2 : 3) + rng.int(0, night ? 0 : 2);
      for (let i = 0; i < count; i++) add(rng.pick(ZONE_LOOT[z]), pointIn(z, rng), rng.chance(0.3));
    }
    if (isFeast(game)) {
      const feast: SpawnKind[] = ["medkit", "medkit", "food", rng.pick(["knives", "spear", "bow", "axe"] as WeaponId[])];
      feast.forEach((k, i) => {
        const a = (i / feast.length) * Math.PI * 2;
        add(k, { x: CENTER + Math.cos(a) * 60, y: CENTER + Math.sin(a) * 60 }, true);
      });
    }
  }

  // Hazards: arena events, plus a few campfires and smouldering patches.
  const fire = FIRE_EVENTS.has(game.arena_event?.title ?? "");
  let h = 0;
  for (const z of eventZones) {
    for (let i = 0; i < 12; i++) {
      const p = pointIn(z, rng, 40);
      hazards.push({ id: `h${h++}`, kind: fire ? "fire" : "fog", x: p.x, y: p.y, r: 50 + rng.int(0, 60) });
    }
  }
  const smoulder = night ? 4 : 3;
  for (let i = 0; i < smoulder; i++) {
    const z = rng.pick(OUTER_ZONES);
    const p = pointIn(z, rng);
    hazards.push({ id: `h${h++}`, kind: "fire", x: p.x, y: p.y, r: 34 + rng.int(0, 24) });
  }

  // Where you start.
  let start: { x: number; y: number };
  if (bloodbath) {
    // Your podium in the ring around the horn.
    const a = ((t.district - 1) / 12) * Math.PI * 2 + rng.next() * 0.3;
    start = { x: CENTER + Math.cos(a) * (HORN_R + 40), y: CENTER + Math.sin(a) * (HORN_R + 40) };
  } else {
    start = pointIn((t.location ?? "cornucopia") as Zone, rng, 120);
  }
  // Never start inside a hazard.
  for (const hz of hazards) {
    if (Math.hypot(hz.x - start.x, hz.y - start.y) < hz.r + 50) {
      hz.x += hz.x > start.x ? 160 : -160;
    }
  }

  return { spawns, hazards, start, night, eventZones, eventTitle: game.arena_event?.title ?? null, closed };
}

// ---------------------------------------------------------------------
// Settling a report on the server.
// ---------------------------------------------------------------------

const CONSUMABLE = new Set<ItemId>(["food", "tainted", "water", "medkit", "snare"]);

export type ExploreOutcome = {
  inventory: ItemId[];
  hp: number;
  hunger: number;
  zone: Zone;
  text: string;
  seek: number;
  exposure: number;
  target: string | null;
  ally: boolean;
  snares: number;
  poisoned: number;
};

function removeOne<T>(list: T[], item: T) {
  const i = list.indexOf(item);
  if (i < 0) return false;
  list.splice(i, 1);
  return true;
}

const isItemId = (x: unknown): x is ItemId => typeof x === "string" && x in ITEMS;
const strList = (x: unknown, max: number) =>
  Array.isArray(x) ? x.filter((s): s is string => typeof s === "string").slice(0, max) : [];

// Parse untrusted JSON into a report, or null if it isn't one.
export function parseReport(raw: string): ExploreReport | null {
  if (!raw.startsWith("{") || raw.length > 6000) return null;
  try {
    const r = JSON.parse(raw);
    if (r?.v !== 1) return null;
    const num = (n: unknown, lo: number, hi: number) =>
      typeof n === "number" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;
    return {
      v: 1,
      x: num(r.x, 0, WORLD),
      y: num(r.y, 0, WORLD),
      picked: [...new Set(strList(r.picked, 60))],
      used: strList(r.used, 30).filter(isItemId),
      lost: strList(r.lost, 30).filter(isItemId),
      burned: strList(r.burned, 30).filter(isItemId),
      hurt: num(r.hurt, 0, 100),
      target: typeof r.target === "string" ? r.target.slice(0, 64) : null,
      ally: typeof r.ally === "string" ? r.ally.slice(0, 64) : null,
      cloak: !!r.cloak,
      done: !!r.done,
      held: isItemId(r.held) ? r.held : null,
    };
  } catch {
    return null;
  }
}

// What a tribute is carrying right now, partway through a round: what they
// started with, plus what they've picked up, minus what they've used or
// thrown. (The round's other effects are settled when it ends.)
export function liveInventory(game: WorldGame, t: Tribute, report: ExploreReport): ItemId[] {
  const world = buildWorld(game, t);
  const byId = new Map(world.spawns.map((s) => [s.id, s]));
  const inv = [...t.inventory];
  for (const id of report.picked) {
    const s = byId.get(id);
    if (s && s.kind !== "berries") inv.push(spawnItem(s)!);
  }
  for (const item of report.used) if (CONSUMABLE.has(item)) removeOne(inv, item);
  for (const item of report.lost) removeOne(inv, item);
  return inv.slice(0, MAX_ITEMS);
}

export function settleReport(
  game: WorldGame, t: Tribute, report: ExploreReport, rng: Rng,
): ExploreOutcome {
  const world = buildWorld(game, t);
  const byId = new Map(world.spawns.map((s) => [s.id, s]));
  const inv = [...t.inventory];
  const notes: string[] = [];
  let hp = 0;
  let hunger = 0;
  let snares = 0;
  let poisoned = 0;
  const found: string[] = [];

  for (const id of report.picked) {
    const s = byId.get(id);
    if (!s) continue;
    if (s.kind === "berries") {
      if (s.poison) {
        hp -= POISON_DAMAGE;
        poisoned++;
      } else hunger -= 12;
      continue;
    }
    const item = spawnItem(s)!;
    inv.push(item);
    found.push(ITEMS[item].emoji);
  }
  for (const item of report.used) {
    if (!CONSUMABLE.has(item) || !removeOne(inv, item)) continue;
    if (item === "food") hunger -= 45;
    if (item === "tainted") {
      hp -= POISON_DAMAGE;
      poisoned++;
    }
    if (item === "water") {
      hunger -= 20;
      hp += 5;
    }
    if (item === "medkit") hp += 35;
    if (item === "snare") snares++;
  }
  const burned: string[] = [];
  for (const item of report.lost) {
    if (!removeOne(inv, item)) continue;
    if (report.burned.includes(item)) burned.push(ITEMS[item].emoji);
  }
  while (inv.length > MAX_ITEMS) inv.pop();

  // Snares catch something overnight (trappers almost always).
  let caught = 0;
  for (let i = 0; i < snares; i++) {
    if (rng.chance(t.skill === "traps" ? 0.9 : 0.55)) {
      hunger -= 30;
      caught++;
    }
  }

  hp -= Math.min(60, Math.round(report.hurt));
  const zone = zoneAt(report.x, report.y);
  const cloak = report.cloak && inv.includes("cloak");

  if (found.length) notes.push(`found ${found.join(" ")}`);
  if (burned.length) notes.push(`lost ${burned.join(" ")} to the flames`);
  if (snares) notes.push(caught ? `your snare caught dinner` : `your snare stayed empty`);
  if (report.hurt >= 1) notes.push(`took ${Math.round(report.hurt)} damage`);
  if (poisoned) notes.push(`ate poisoned food`);

  const exposure = cloak ? 0.15 : zone === "meadow" || zone === "cornucopia" ? 0.7 : zone === "forest" || zone === "swamp" ? 0.35 : 0.5;
  return {
    inventory: inv,
    hp,
    hunger,
    zone,
    text: notes.length ? `You ${notes.join(", ")}.` : "You kept your head down and survived.",
    seek: report.target ? 1 : 0,
    exposure,
    target: report.target,
    ally: !!report.ally,
    snares,
    poisoned,
  };
}
