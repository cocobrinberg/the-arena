// The game engine: pure functions that take the current game state and
// return the next one. The server runs these; nothing here touches the
// database, so it can be tested on its own.

import {
  DISTRICT_COLORS, DISTRICTS, ITEMS, MAX_PLAYERS_PER_DISTRICT, POISON_DAMAGE, ZONES, fightingWeapon,
  type ArenaEvent, type Game, type GameEntry, type GameEvent, type ItemId,
  type Personality, type ReapingSlot, type SceneView, type Skill, type Tribute,
  type WeaponId, type Zone,
} from "@/lib/game";
import { simulateFight } from "@/lib/fight/headless";
import type { FighterSetup, FightResult } from "@/lib/fight/sim";
import { BOT_NAMES } from "./names";
import { createRng, type Rng } from "./rng";
import { SCENES, SCENE_BY_ID, type Choice, type Outcome, type SceneContext } from "./scenes";
import { parseReport, settleReport } from "@/lib/explore/world";

export type EngineEvent = { kind: GameEvent["kind"]; text: string; tribute_ids: string[] };
export type PendingFight = { a_id: string; b_id: string; a_start_hp: number; b_start_hp: number; seed: number };

export const ALL_ZONES: Zone[] = ["cornucopia", "forest", "river", "cliffs", "meadow", "swamp"];
const CLOSE_ORDER: Zone[] = ["swamp", "meadow", "cliffs", "river", "forest"];
const WEAPON_LOOT: WeaponId[] = ["knives", "spear", "bow", "axe"];
const SUPPLY_LOOT: ItemId[] = ["food", "water", "medkit", "snare", "cloak", "food"];
const MAX_ITEMS = 6;

const label = (t: Tribute) => `${t.name} (D${t.district})`;
const alive = (ts: Tribute[]) => ts.filter((t) => t.alive);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

// ====================================================================
// Reaping
// ====================================================================

export type ReapingPlan = {
  tributes: Omit<Tribute, "id" | "game_id">[];
  schedule: Omit<ReapingSlot, "tributeIds">[];
  slotsByDistrict: Map<number, number[]>; // district -> indexes into tributes
  total: number;
  entries: GameEntry[]; // the players who made it in, with the districts they were sent to
};

export function randomStats(rng: Rng) {
  const s = [1, 1, 1];
  let points = 6;
  while (points > 0) {
    const i = rng.int(0, 2);
    if (s[i] < 5) {
      s[i]++;
      points--;
    }
  }
  return { strength: s[0], speed: s[1], survival: s[2] };
}

// Spread the players across the districts, at most MAX_PLAYERS_PER_DISTRICT each.
export function assignDistricts(entries: GameEntry[], perDistrict: number, rng: Rng): GameEntry[] {
  const cap = Math.min(MAX_PLAYERS_PER_DISTRICT, perDistrict);
  const players = rng.shuffle(entries).slice(0, cap * DISTRICTS.length);
  // One player per district first, then a second; each pass in a fresh random order.
  const order: number[] = [];
  for (let pass = 0; pass < cap; pass++) order.push(...rng.shuffle(DISTRICTS));
  return players.map((e, i) => ({ ...e, district: order[i] }));
}

export function planReaping(game: Game, allEntries: GameEntry[], rng: Rng): ReapingPlan {
  const perDistrict = game.per_district;
  const entries = assignDistricts(allEntries, perDistrict, rng);
  const usedNames = new Set(allEntries.map((e) => e.display_name.toLowerCase()));
  const botNames = rng.shuffle(BOT_NAMES).filter((n) => !usedNames.has(n.toLowerCase()));
  let botIndex = 0;

  const tributes: ReapingPlan["tributes"] = [];
  const schedule: ReapingPlan["schedule"] = [];
  const slotsByDistrict = new Map<number, number[]>();
  let clock = 4000; // lead-in before District 1

  for (const district of DISTRICTS) {
    const bowl = rng.shuffle(entries.filter((e) => e.district === district));
    const drawn = bowl.slice(0, perDistrict);
    const leftovers = bowl.length - drawn.length;
    const indexes: number[] = [];

    for (let slot = 0; slot < perDistrict; slot++) {
      const entry = drawn[slot];
      const isBot = !entry;
      const stats = isBot ? randomStats(rng) : { strength: 3, speed: 3, survival: 3 };
      indexes.push(tributes.length);
      tributes.push({
        user_id: entry?.user_id ?? null,
        name: entry?.display_name ?? botNames[botIndex++ % botNames.length],
        district,
        is_bot: isBot,
        volunteered: false,
        health: 100,
        hunger: 0,
        ...stats,
        skill: isBot ? rng.pick<Skill>(["spear", "knives", "bow", "fists", "traps"]) : "fists",
        inventory: [],
        location: "cornucopia",
        alive: true,
        kills: 0,
        died_day: null,
        trained: isBot,
        has_chosen: false,
        ally_id: null,
        scene: null,
        last_outcome: null,
        drawn_name: null,
        reap_order: tributes.length,
        killed_by: null,
        personality: isBot ? rng.pick<Personality>(["hunter", "survivor", "schemer"]) : null,
        place: null,
      });
    }
    slotsByDistrict.set(district, indexes);

    const anyHuman = drawn.length > 0;
    const reveal = anyHuman ? 2500 : 1200;
    const perName = anyHuman ? 1800 : 700;
    const namesDone = clock + reveal + perName * perDistrict;
    const volunteerUntil = leftovers > 0 ? namesDone + 9000 : null;
    const end = (volunteerUntil ?? namesDone) + (anyHuman ? 1500 : 500);
    schedule.push({ district, start: clock, reveal, perName, volunteerUntil, end });
    clock = end;
  }
  return { tributes, schedule, slotsByDistrict, total: clock + 2000, entries };
}

// ====================================================================
// Scenes
// ====================================================================

export function openZones(game: Pick<Game, "closed_zones">) {
  return ALL_ZONES.filter((z) => !game.closed_zones.includes(z));
}

export function isFinale(game: Game, aliveCount: number) {
  if (game.phase === "bloodbath") return false;
  return (aliveCount <= 4 && game.day >= 3) || game.day >= 5;
}

function isFeast(game: Game) {
  if (game.phase !== "day") return false;
  if (game.twist === "daily_feast") return game.day >= 2;
  return game.day === 3;
}

export function sceneContext(t: Tribute, game: Game, tributes: Tribute[]): SceneContext {
  const zone = (t.location ?? "cornucopia") as Zone;
  const ally = t.ally_id ? tributes.find((x) => x.id === t.ally_id && x.alive) ?? null : null;
  const aliveCount = alive(tributes).length;
  return {
    t, game, zone, ally, aliveCount,
    feast: isFeast(game),
    finale: isFinale(game, aliveCount),
    zoneClosing: game.closed_zones.includes(zone),
    eventHere: !!game.arena_event?.zones.includes(zone),
  };
}

function availableChoices(choices: Choice[], ctx: SceneContext) {
  return choices.filter((c) => !c.requires || c.requires(ctx));
}

export function dealScene(t: Tribute, game: Game, tributes: Tribute[], rng: Rng): SceneView {
  const ctx = sceneContext(t, game, tributes);
  const candidates = SCENES.filter(
    (s) =>
      s.phases.includes(game.phase as "bloodbath" | "day" | "night") &&
      (!s.zones || s.zones.includes(ctx.zone)) &&
      (!s.when || s.when(ctx)),
  );
  const scene =
    rng.weighted(candidates, (s) => {
      let w = typeof s.weight === "function" ? s.weight(ctx) : s.weight ?? 1;
      if (s.zones) w *= 1.6;
      if (t.scene?.id === s.id) w *= 0.15; // avoid repeats
      return w;
    }) ?? SCENES[0];
  return {
    id: scene.id,
    title: scene.title,
    text: typeof scene.text === "function" ? scene.text(ctx) : scene.text,
    choices: availableChoices(scene.choices, ctx).map((c) => ({ id: c.id, label: c.label, hint: c.hint })),
  };
}

export function dealScenes(game: Game, tributes: Tribute[], rng: Rng) {
  for (const t of tributes) {
    if (!t.alive) continue;
    t.scene = dealScene(t, game, tributes, rng);
    t.has_chosen = false;
  }
}

function botChoice(t: Tribute, choices: Choice[], rng: Rng): Choice {
  const p = t.personality ?? "schemer";
  const base: Record<Personality, Record<Choice["tag"], number>> = {
    hunter: { aggressive: 4, balanced: 2, cautious: 1 },
    survivor: { aggressive: 1, balanced: 2, cautious: 4 },
    schemer: { aggressive: 2, balanced: 4, cautious: 2 },
  };
  return (
    rng.weighted(choices, (c) => {
      let w = base[p][c.tag];
      if (t.health < 40 && c.tag === "cautious") w *= 2.5;
      if (t.health < 40 && c.tag === "aggressive") w *= 0.4;
      if (c.id === "betray" && t.health < 60) w *= 0.3;
      if (c.id === "medicine" || c.id === "eat") w *= 3;
      return w;
    }) ?? choices[0]
  );
}

// A player who didn't choose in time gets a random option, so sitting
// out is never a winning strategy.
function defaultChoice(choices: Choice[], rng: Rng): Choice {
  return rng.pick(choices);
}

// ====================================================================
// Items, damage, death
// ====================================================================

function gainItem(t: Tribute, kind: NonNullable<Outcome["gain"]>, rng: Rng): ItemId | null {
  let item: ItemId;
  if (kind === "weapon") {
    const preferred = WEAPON_LOOT.includes(t.skill as WeaponId) ? (t.skill as WeaponId) : null;
    const missing = WEAPON_LOOT.filter((w) => !t.inventory.includes(w));
    if (preferred && !t.inventory.includes(preferred) && rng.chance(0.5)) item = preferred;
    else if (missing.length) item = rng.pick(missing);
    else item = rng.pick(SUPPLY_LOOT);
  } else if (kind === "supply") {
    item = rng.pick(SUPPLY_LOOT);
  } else {
    item = kind;
  }
  if (t.inventory.length >= MAX_ITEMS) {
    // Drop a duplicate supply to make room, otherwise skip.
    const dupe = t.inventory.findIndex((i, idx) => t.inventory.indexOf(i) !== idx);
    if (dupe < 0) return null;
    t.inventory.splice(dupe, 1);
  }
  t.inventory = [...t.inventory, item];
  return item;
}

function removeItem(t: Tribute, item: ItemId) {
  const i = t.inventory.indexOf(item);
  if (i >= 0) t.inventory = t.inventory.filter((_, idx) => idx !== i);
}

class DeathTracker {
  constructor(private tributes: Tribute[], private game: Game, private events: EngineEvent[]) {}
  deaths = 0;

  kill(t: Tribute, cause: string, killer?: Tribute) {
    if (!t.alive) return;
    const remaining = alive(this.tributes).length;
    if (!killer && remaining <= 1) {
      t.health = 1; // the last tribute standing can't die to the environment
      return;
    }
    t.alive = false;
    t.health = 0;
    t.died_day = this.game.day;
    t.killed_by = killer ? killer.name : cause;
    t.place = remaining;
    t.has_chosen = false;
    this.deaths++;
    if (t.ally_id) {
      const ally = this.tributes.find((x) => x.id === t.ally_id);
      if (ally) ally.ally_id = null;
      t.ally_id = null;
    }
    if (!killer) {
      this.events.push({ kind: "death", text: `${label(t)} was killed by ${cause}.`, tribute_ids: [t.id] });
    }
  }
}

// ====================================================================
// Fights
// ====================================================================

// held: the weapon in their hand on the map, if they're carrying it; they
// start the fight with it. Otherwise their best weapon.
export function fighterSetup(t: Tribute, held?: ItemId | null): FighterSetup {
  const inHand = held && held !== "fists" && ITEMS[held]?.weapon && t.inventory.includes(held) ? (held as WeaponId) : null;
  return {
    name: t.name,
    color: DISTRICT_COLORS[(t.district - 1) % DISTRICT_COLORS.length],
    hp: Math.max(1, t.health),
    weapon: inHand ?? fightingWeapon(t),
    weapons: [...new Set(t.inventory.filter((i): i is WeaponId => !!ITEMS[i]?.weapon && i !== "fists"))],
    skill: t.skill,
    strength: t.strength,
    speed: t.speed,
    survival: t.survival,
  };
}

const BOLDNESS: Record<Personality, number> = { hunter: 0.8, survivor: 0.35, schemer: 0.6 };

const KILL_VERBS: Record<WeaponId, string[]> = {
  fists: ["beat", "strangled", "overpowered"],
  knives: ["knifed", "cut down", "stabbed"],
  spear: ["ran through", "speared", "impaled"],
  bow: ["shot", "put an arrow through", "shot down"],
  axe: ["cut down", "hacked down", "felled"],
};

export function applyFightResult(
  game: Game, tributes: Tribute[], fight: { a_id: string; b_id: string }, result: FightResult, rng: Rng,
): { events: EngineEvent[]; summary: string; changed: string[] } {
  const events: EngineEvent[] = [];
  const a = tributes.find((t) => t.id === fight.a_id)!;
  const b = tributes.find((t) => t.id === fight.b_id)!;
  const deaths = new DeathTracker(tributes, game, events);
  const pair = [a, b] as const;

  // Health can only go down in a fight, never up.
  a.health = clamp(Math.round(result.hp[0]), 0, a.health);
  b.health = clamp(Math.round(result.hp[1]), 0, b.health);

  const wasAllies = a.ally_id === b.id;
  if (wasAllies) {
    a.ally_id = null;
    b.ally_id = null;
  }

  let summary: string;
  if (result.reason === "ko" && result.winner !== null) {
    const w = pair[result.winner];
    const l = pair[1 - result.winner];
    const verb = rng.pick(KILL_VERBS[fightingWeapon(w)]);
    deaths.kill(l, w.name, w);
    w.kills++;
    // Victory steadies you: adrenaline and the loser's food.
    w.health = clamp(w.health + 20, 0, 100);
    w.hunger = clamp(w.hunger - 25, 0, 100);
    // Loot: take weapons you don't have, plus one supply.
    for (const item of l.inventory) {
      if (w.inventory.length >= MAX_ITEMS) break;
      if (ITEMS[item].weapon && !w.inventory.includes(item)) w.inventory = [...w.inventory, item];
    }
    const supply = l.inventory.find((i) => !ITEMS[i].weapon);
    if (supply && w.inventory.length < MAX_ITEMS) w.inventory = [...w.inventory, supply];
    l.inventory = [];
    summary = `${label(w)} ${verb} ${wasAllies ? "their former ally " : ""}${label(l)}.`;
    events.push({ kind: "death", text: summary, tribute_ids: [w.id, l.id] });
  } else if (result.reason === "fled" && result.fled !== null) {
    const f = pair[result.fled];
    const o = pair[1 - result.fled];
    f.health = Math.max(1, f.health - 6);
    const escape = openZones(game).filter((z) => z !== f.location);
    f.location = escape.length ? rng.pick(escape) : f.location;
    summary = `${label(f)} fled from ${label(o)}, wounded, into ${ZONES[f.location as Zone].name}.`;
    events.push({ kind: "fight", text: summary, tribute_ids: [f.id, o.id] });
  } else {
    summary = `${label(a)} and ${label(b)} fought to exhaustion and staggered apart.`;
    events.push({ kind: "fight", text: summary, tribute_ids: [a.id, b.id] });
  }
  return { events, summary, changed: [a.id, b.id, a.ally_id, b.ally_id].filter(Boolean) as string[] };
}

export function simulateTributeFight(
  a: Tribute, b: Tribute, seed: number, held: [ItemId | null, ItemId | null] = [null, null],
): FightResult {
  return simulateFight(fighterSetup(a, held[0]), fighterSetup(b, held[1]), seed, [
    a.is_bot ? BOLDNESS[a.personality ?? "schemer"] : 0.7,
    b.is_bot ? BOLDNESS[b.personality ?? "schemer"] : 0.7,
  ]);
}

// ====================================================================
// Resolving a phase
// ====================================================================

export type PhaseResolution = {
  events: EngineEvent[];
  pendingFights: PendingFight[];
  quietPhases: number;
};

type Intent = { seek: number; exposure: number; ally: boolean; betray: boolean; target?: string | null };

export function resolvePhase(
  game: Game, tributes: Tribute[], picks: Map<string, string>, seed: number,
): PhaseResolution {
  const rng = createRng(seed);
  const events: EngineEvent[] = [];
  const deaths = new DeathTracker(tributes, game, events);
  const intents = new Map<string, Intent>();
  const zones = openZones(game);
  const startAlive = alive(tributes);

  // 1. Every living tribute plays out their scene.
  for (const t of startAlive) {
    // Players who walked the arena map: settle what they actually did.
    const report = !t.is_bot ? parseReport(picks.get(t.id) ?? "") : null;
    if (report) {
      const out = settleReport(game, t, report, rng);
      t.inventory = out.inventory;
      t.health = clamp(t.health + out.hp, 0, 100);
      t.hunger = clamp(t.hunger + out.hunger, 0, 100);
      const from = t.location;
      t.location = out.zone;
      const moved = t.location !== from ? `  (→ ${ZONES[t.location].name})` : "";
      t.last_outcome = `${out.text}${moved}`;
      const target = out.target ? startAlive.find((x) => x.id === out.target && x.id !== t.id && x.alive) : undefined;
      if (target) t.last_outcome += ` You went after ${target.name}.`;
      intents.set(t.id, {
        seek: target ? 1 : 0,
        exposure: out.exposure,
        ally: out.ally && !target,
        betray: !!target && target.id === t.ally_id,
        target: target?.id ?? null,
      });
      if (t.health <= 0) deaths.kill(t, out.poisoned ? "poisoned food" : report.hurt > 0 ? "the arena's fires" : "their wounds");
      continue;
    }
    const scene = t.scene ? SCENE_BY_ID.get(t.scene.id) : undefined;
    if (!scene) {
      intents.set(t.id, { seek: 0, exposure: 0.5, ally: false, betray: false });
      continue;
    }
    const ctx = sceneContext(t, game, tributes);
    const options = availableChoices(scene.choices, ctx);
    const picked = picks.get(t.id);
    const choice = t.is_bot
      ? botChoice(t, options, rng)
      : options.find((c) => c.id === picked) ?? defaultChoice(options, rng);

    let outcome = choice.success;
    let prefix = "";
    if (choice.check) {
      const { stat, dc, skill } = choice.check;
      const bonus = skill && t.skill === skill ? 2 : 0;
      const roll = rng.int(1, 6);
      const total = roll + t[stat] + bonus;
      const passed = total >= dc;
      if (!passed && choice.fail) outcome = choice.fail;
      const statName = stat[0].toUpperCase() + stat.slice(1);
      prefix = `${passed ? "✓" : "✗"} ${statName} check: rolled ${total} (needed ${dc}). `;
    }

    const notes: string[] = [];
    if (outcome.use) removeItem(t, outcome.use);
    if (outcome.gain) {
      const item = gainItem(t, outcome.gain, rng);
      if (item) notes.push(`+ ${ITEMS[item].emoji} ${ITEMS[item].name}`);
    }
    if (outcome.hp) {
      t.health = clamp(t.health + outcome.hp, 0, 100);
      notes.push(`${outcome.hp > 0 ? "+" : ""}${outcome.hp} health`);
    }
    if (outcome.hunger) t.hunger = clamp(t.hunger + outcome.hunger, 0, 100);
    // Hiding means not foraging.
    if (choice.tag === "cautious" && !outcome.hunger && !outcome.use) t.hunger = clamp(t.hunger + 10, 0, 100);
    if (outcome.move) {
      const from = (t.location ?? "cornucopia") as Zone;
      const safe = zones.filter((z) => z !== from && !game.arena_event?.zones.includes(z));
      t.location =
        outcome.move === "random" || outcome.move === "safe"
          ? rng.pick(safe.length ? safe : zones)
          : zones.includes(outcome.move) ? outcome.move : rng.pick(zones);
      if (t.location !== from) notes.push(`→ ${ZONES[t.location as Zone].name}`);
    }
    t.last_outcome = `${prefix}${outcome.text}${notes.length ? `  (${notes.join(", ")})` : ""}`;
    if (outcome.log) {
      events.push({ kind: "story", text: outcome.log.replace("{name}", label(t)), tribute_ids: [t.id] });
    }
    intents.set(t.id, {
      seek: outcome.seek ?? 0,
      exposure: outcome.exposure ?? 0.5,
      ally: !!outcome.ally,
      betray: !!outcome.betray,
    });
    if (t.health <= 0) deaths.kill(t, outcome.cause ?? "their wounds");
  }

  // 2. Hunger and the environment.
  for (const t of alive(tributes)) {
    const gain = game.phase === "day" ? Math.max(4, 16 - t.survival * 2) : game.phase === "night" ? 5 : 3;
    t.hunger = clamp(t.hunger + gain, 0, 100);
    if (t.inventory.includes("food") && t.hunger >= 75) {
      removeItem(t, "food");
      t.hunger = clamp(t.hunger - 50, 0, 100);
    } else if (t.inventory.includes("tainted") && t.hunger >= 75) {
      // Starving, they eat the rations that smelled off.
      removeItem(t, "tainted");
      t.health -= POISON_DAMAGE;
      t.last_outcome = `${t.last_outcome ?? ""} You were so hungry you ate your rations. They were poisoned (-${POISON_DAMAGE} health).`;
      if (t.health <= 0) deaths.kill(t, "poisoned food");
    }
    if (t.inventory.includes("water") && t.hunger >= 60 && rng.chance(0.5)) {
      removeItem(t, "water");
      t.hunger = clamp(t.hunger - 20, 0, 100);
    }
    if (t.hunger >= 90) t.health -= 12;
    else if (t.hunger >= 70) t.health -= 6;
    // Sudden death: from day 7 the arena collapses, so every game ends.
    if (game.day >= 7) {
      const crush = 8 * (game.day - 6);
      t.health -= crush;
      t.last_outcome = `${t.last_outcome ?? ""} The arena is collapsing around you (-${crush} health).`;
    }
    if (game.closed_zones.includes(t.location as Zone)) {
      t.health -= 25;
      t.location = rng.pick(zones);
      t.last_outcome = `${t.last_outcome ?? ""} The closing walls caught you before you escaped (-25 health).`;
    }
    if (t.health <= 0) {
      deaths.kill(t, game.day >= 7 ? "the collapsing arena" : t.hunger >= 70 ? "starvation" : "their wounds");
    }
  }

  // 3. Alliances form between tributes who reached out.
  if (game.twist !== "lone_wolves") {
    const seekers = rng.shuffle(alive(tributes).filter((t) => intents.get(t.id)?.ally && !t.ally_id));
    while (seekers.length >= 2) {
      const a = seekers.shift()!;
      const sameZone = seekers.findIndex((b) => b.location === a.location);
      const b = seekers.splice(sameZone >= 0 ? sameZone : 0, 1)[0];
      a.ally_id = b.id;
      b.ally_id = a.id;
      b.location = a.location;
      a.last_outcome = `${a.last_outcome ?? ""} You found ${b.name} from District ${b.district}. You're allies now.`;
      b.last_outcome = `${b.last_outcome ?? ""} You found ${a.name} from District ${a.district}. You're allies now.`;
      events.push({ kind: "alliance", text: `${label(a)} and ${label(b)} formed an alliance.`, tribute_ids: [a.id, b.id] });
    }
    for (const t of seekers) t.last_outcome = (t.last_outcome ?? "") + " You waited, but no one answered your signal.";
  }

  // 4. Encounters: who finds whom.
  const living = alive(tributes);
  const engaged = new Set<string>();
  const pairs: [Tribute, Tribute][] = [];
  const finale = isFinale(game, living.length);
  const bloodbath = game.phase === "bloodbath";
  const pressure = (bloodbath ? 1.6 : 1) + 0.2 * game.quiet_phases + (game.day >= 4 ? 0.25 : 0);
  // Fights also break out live during the phase (see liveSkirmishes), so
  // fewer happen here. The bloodbath is all live: one big battle at the horn.
  const maxFights = finale
    ? Math.floor(living.length / 2)
    : bloodbath ? 0 : Math.max(1, Math.ceil(living.length / 6));
  // Hiding spots run out as the days pass: nobody stays hidden forever.
  const exposureFloor = Math.min(0.6, 0.1 * (game.day - 1));
  const exposure = (t: Tribute) => Math.max(exposureFloor, intents.get(t.id)?.exposure ?? 0.5);
  const engage = (a: Tribute, b: Tribute) => {
    pairs.push([a, b]);
    engaged.add(a.id);
    engaged.add(b.id);
  };

  // Betrayals first.
  for (const t of living) {
    if (engaged.has(t.id) || !intents.get(t.id)?.betray || !t.ally_id) continue;
    const ally = living.find((x) => x.id === t.ally_id);
    if (ally && !engaged.has(ally.id)) {
      events.push({ kind: "fight", text: `${label(t)} turned on their ally ${label(ally)}!`, tribute_ids: [t.id, ally.id] });
      engage(t, ally);
    }
  }

  const hunters = rng.shuffle(living).sort((x, y) => (intents.get(y.id)?.seek ?? 0) - (intents.get(x.id)?.seek ?? 0));
  for (const h of hunters) {
    if (pairs.length >= maxFights) break;
    const seek = finale ? Math.max(0.8, intents.get(h.id)?.seek ?? 0) : intents.get(h.id)?.seek ?? 0;
    if (engaged.has(h.id) || seek <= 0) continue;
    const prey = living.filter((p) => p.id !== h.id && !engaged.has(p.id) && p.id !== h.ally_id);
    // A player who chased someone down on the map goes after exactly them.
    const chased = intents.get(h.id)?.target;
    const marked = chased ? prey.find((p) => p.id === chased) : undefined;
    const target = marked ?? rng.weighted(prey, (p) => exposure(p) * (p.location === h.location ? 3 : 0.7) + 0.02);
    if (!target) continue;
    const found = finale || (!!marked && rng.chance(0.85)) || rng.chance(clamp(seek * (0.3 + 0.7 * exposure(target)) * pressure, 0, 0.95));
    if (found) {
      if (target.location !== h.location) h.location = target.location;
      engage(h, target);
    } else if (seek >= 0.5 && rng.chance(0.45)) {
      const item = gainItem(h, rng.chance(0.3) ? "weapon" : "supply", rng);
      h.hunger = clamp(h.hunger - 15, 0, 100);
      h.last_outcome = `${h.last_outcome ?? ""} You found no one, but you found their abandoned camp${item ? ` (+ ${ITEMS[item].emoji} ${ITEMS[item].name})` : ""}.`;
    } else if (seek >= 0.8) {
      h.last_outcome = (h.last_outcome ?? "") + " You searched for hours but found no one.";
    }
  }

  // Careless tributes stumble into each other.
  for (const a of rng.shuffle(living)) {
    if (pairs.length >= maxFights) break;
    if (engaged.has(a.id) || exposure(a) < 0.7) continue;
    const b = living.find(
      (x) => x.id !== a.id && !engaged.has(x.id) && x.location === a.location && exposure(x) >= 0.6 && x.id !== a.ally_id,
    );
    if (b && rng.chance((bloodbath ? 0.55 : 0.3) * pressure)) engage(a, b);
  }

  // Nobody has died for a while? The arena forces a confrontation.
  if (pairs.length === 0 && !bloodbath && living.length >= 2 && game.quiet_phases >= 2) {
    const [a, b] = rng.shuffle(living.filter((t) => !engaged.has(t.id)));
    if (a && b && a.ally_id !== b.id) {
      events.push({ kind: "arena", text: `The Gamemakers drove ${label(a)} and ${label(b)} together.`, tribute_ids: [a.id, b.id] });
      engage(a, b);
    }
  }

  // 5. Fight! Bot-only fights are settled now; any fight with a player waits for them.
  const pendingFights: PendingFight[] = [];
  for (let [a, b] of pairs) {
    if (a.is_bot && !b.is_bot) [a, b] = [b, a]; // a human player is always side A
    const fightSeed = rng.int(1, 2147483646);
    if (a.is_bot && b.is_bot) {
      const result = simulateTributeFight(a, b, fightSeed);
      const applied = applyFightResult(game, tributes, { a_id: a.id, b_id: b.id }, result, rng);
      events.push(...applied.events);
      for (const t of [a, b]) {
        t.last_outcome = `${t.last_outcome ?? ""} ${applied.summary}`;
      }
    } else {
      pendingFights.push({ a_id: a.id, b_id: b.id, a_start_hp: a.health, b_start_hp: b.health, seed: fightSeed });
      for (const [me, them] of [[a, b], [b, a]] as const) {
        if (!me.is_bot) me.last_outcome = `${me.last_outcome ?? ""} Then ${them.name} from District ${them.district} came at you. Fight!`;
      }
    }
  }

  const deathCount = startAlive.length - alive(tributes).length;
  return {
    events,
    pendingFights,
    quietPhases: deathCount > 0 || pendingFights.length > 0 ? 0 : game.quiet_phases + 1,
  };
}

// ====================================================================
// Live fights during a phase
// ====================================================================

// Called every few seconds while a phase runs. Bots fight each other (and
// come after players) right then, instead of waiting for the phase to end.
// The bloodbath is one big battle: nearly everyone at the horn is fighting.
export function liveSkirmishes(
  game: Game, tributes: Tribute[], busy: Set<string>, playerZones: Map<string, Zone>, seed: number,
): { events: EngineEvent[]; pendingFights: PendingFight[]; changed: Set<string> } {
  const rng = createRng(seed);
  const events: EngineEvent[] = [];
  const pendingFights: PendingFight[] = [];
  const changed = new Set<string>();
  const bloodbath = game.phase === "bloodbath";
  const living = alive(tributes);
  if (living.length < 2) return { events, pendingFights, changed };
  const free = living.filter((t) => !busy.has(t.id));
  const zoneOf = (t: Tribute) => (t.is_bot ? t.location : playerZones.get(t.id) ?? t.location);

  // In the bloodbath, stop once ~40% of the field has fallen; the rest scatter.
  const fallenToday = tributes.filter((t) => !t.alive && t.died_day === game.day).length;
  const bloodbathCap = Math.ceil(tributes.length * 0.4);
  const pairsWanted = bloodbath
    ? (fallenToday >= bloodbathCap ? 0 : rng.int(1, 3))
    : rng.chance(0.35 + 0.1 * game.quiet_phases) ? 1 : 0;

  const bots = rng.shuffle(free.filter((t) => t.is_bot && (!bloodbath || t.location === "cornucopia")));
  const taken = new Set<string>();
  for (let i = 0; i < pairsWanted; i++) {
    const a = bots.find((t) => !taken.has(t.id));
    if (!a) break;
    const b = bots.find((t) => !taken.has(t.id) && t.id !== a.id && t.id !== a.ally_id && (bloodbath || t.location === a.location))
      ?? (bloodbath ? undefined : bots.find((t) => !taken.has(t.id) && t.id !== a.id && t.id !== a.ally_id));
    if (!b) break;
    taken.add(a.id).add(b.id);
    if (b.location !== a.location) b.location = a.location;
    const result = simulateTributeFight(a, b, rng.int(1, 2147483646));
    const applied = applyFightResult(game, tributes, { a_id: a.id, b_id: b.id }, result, rng);
    events.push(...applied.events);
    applied.changed.forEach((id) => changed.add(id));
  }

  // A bot comes after a player. Very likely in the bloodbath if you're at the horn.
  for (const p of rng.shuffle(free.filter((t) => !t.is_bot))) {
    const zone = zoneOf(p);
    const chance = bloodbath ? (zone === "cornucopia" ? 0.3 : 0.04) : 0.07;
    if (!rng.chance(chance)) continue;
    const hunter = rng.weighted(
      free.filter((t) => t.is_bot && !taken.has(t.id) && t.id !== p.ally_id),
      (t) => (t.location === zone ? 3 : 0.3) * (t.personality === "hunter" ? 3 : t.personality === "schemer" ? 1.5 : 0.5),
    );
    if (!hunter) continue;
    taken.add(hunter.id).add(p.id);
    hunter.location = zone ?? hunter.location;
    changed.add(hunter.id);
    p.last_outcome = `${hunter.name} from District ${hunter.district} came at you. Fight!`;
    changed.add(p.id);
    pendingFights.push({ a_id: p.id, b_id: hunter.id, a_start_hp: p.health, b_start_hp: hunter.health, seed: rng.int(1, 2147483646) });
    break; // one ambush per tick
  }
  return { events, pendingFights, changed };
}

// ====================================================================
// Moving to the next phase
// ====================================================================

const ARENA_EVENTS: Omit<ArenaEvent, "zones">[] = [
  { title: "Wildfire", text: "A wall of fire roars through the trees, driven by an unnatural wind." },
  { title: "Flash Flood", text: "The ground rumbles, and then the water comes: a brown torrent, waist high and rising." },
  { title: "Mutt Pack", text: "Howls. Dozens of them. Something bred in a lab has been released, and it's hungry." },
  { title: "Tracker Swarm", text: "A humming cloud of engineered wasps pours from a hidden hive." },
  { title: "Poison Fog", text: "A pale fog creeps in, and where it touches skin, blisters rise." },
  { title: "Earthquake", text: "The ground splits open. Boulders tumble from above." },
];

export type NextPhase = {
  game: Partial<Game>;
  events: EngineEvent[];
  finished: boolean;
};

export function finishIfOver(game: Game, tributes: Tribute[]): NextPhase | null {
  const living = alive(tributes);
  if (living.length > 1) return null;
  const winner =
    living[0] ??
    [...tributes].sort((x, y) => (x.place ?? 99) - (y.place ?? 99) || y.kills - x.kills)[0];
  winner.place = 1;
  return {
    game: { status: "finished", winner_tribute_id: winner.id, phase_state: "recap" },
    events: [{ kind: "story", text: `${label(winner)} is the victor of the Games!`, tribute_ids: [winner.id] }],
    finished: true,
  };
}

export function advancePhase(game: Game, tributes: Tribute[], seed: number): NextPhase {
  const over = finishIfOver(game, tributes);
  if (over) return over;

  const rng = createRng(seed);
  const events: EngineEvent[] = [];
  const next: Partial<Game> = { phase_state: "choosing" };

  // Day -> night (same day); night/bloodbath -> next day... bloodbath is day 1 morning.
  if (game.phase === "day" || game.phase === "bloodbath") {
    next.phase = "night";
    next.day = game.day;
  } else {
    next.phase = "day";
    next.day = game.day + 1;
    // End of the night: the sky shows everyone who fell since dawn.
    const fallen = tributes.filter((t) => t.died_day === game.day);
    events.push({
      kind: "cannon",
      text: fallen.length
        ? `${fallen.length} cannon${fallen.length > 1 ? "s" : ""} on day ${game.day}. The fallen: ${fallen.map(label).join(", ")}.`
        : `No cannons on day ${game.day}. The sky stays dark.`,
      tribute_ids: fallen.map((t) => t.id),
    });
  }

  // Shrinking arena: a zone closes at the start of each day from day 2.
  let closed = game.closed_zones;
  if (game.twist === "shrinking_arena" && next.phase === "day" && next.day! >= 2) {
    const toClose = CLOSE_ORDER.find((z) => !closed.includes(z));
    if (toClose) {
      closed = [...closed, toClose];
      next.closed_zones = closed;
      events.push({ kind: "arena", text: `${ZONES[toClose].name} is closing. Anyone inside must get out.`, tribute_ids: [] });
    }
  }

  // Arena events.
  const nextGame = { ...game, ...next, closed_zones: closed } as Game;
  const living = alive(tributes);
  if (nextGame.day >= 2 && !isFinale(nextGame, living.length) && rng.chance(0.3)) {
    const occupied = [...new Set(living.map((t) => t.location as Zone))].filter((z) => !closed.includes(z));
    const zones = rng.shuffle(occupied).slice(0, rng.int(1, 2));
    if (zones.length) {
      const ev = { ...rng.pick(ARENA_EVENTS), zones };
      next.arena_event = ev;
      nextGame.arena_event = ev;
      events.push({ kind: "arena", text: `${ev.title} in ${zones.map((z) => ZONES[z].name).join(" and ")}!`, tribute_ids: [] });
    } else {
      next.arena_event = null;
    }
  } else {
    next.arena_event = null;
    nextGame.arena_event = null;
  }

  if (isFinale(nextGame, living.length) && !isFinale(game, living.length)) {
    events.push({ kind: "arena", text: "The finale has begun. All roads lead to the Cornucopia.", tribute_ids: [] });
  }
  if (nextGame.day >= 7 && next.phase === "day" && game.phase === "night") {
    events.push({ kind: "arena", text: "The arena itself is collapsing. Every hour now costs blood.", tribute_ids: [] });
  }

  dealScenes(nextGame, tributes, rng);
  return { game: next, events, finished: false };
}

export function startArena(game: Game, tributes: Tribute[], seed: number) {
  const rng = createRng(seed);
  for (const t of tributes) {
    t.trained = true; // untrained players keep the default 3/3/3
    t.location = "cornucopia";
  }
  const next: Partial<Game> = {
    status: "arena", day: 1, phase: "bloodbath", phase_state: "choosing",
    arena_event: null, closed_zones: [], quiet_phases: 0,
  };
  dealScenes({ ...game, ...next } as Game, tributes, rng);
  return next;
}
