// Real-time fight simulation. Pure and deterministic: the browser runs it
// at 60 ticks/second and draws it with Phaser; the server can run it
// headless (bot vs bot) in a few milliseconds.

import type { Skill, WeaponId } from "@/lib/game";

export const ARENA_W = 960;
export const TICK_RATE = 60;
export const MAX_TICKS = TICK_RATE * 60; // 60-second time limit
export const FLEE_TICKS = 70; // hold against the edge this long to escape
const GRAVITY = 0.65;
const JUMP_V = 11.5;
const BODY_W = 34;

export type FightInput = {
  left: boolean;
  right: boolean;
  jump: boolean;
  light: boolean;
  heavy: boolean;
  block: boolean;
  dodge: boolean;
  sprint: boolean;
  throw: boolean;
  slot: number; // index into setup.weapons to switch to, -1 = keep current
};
export type ButtonKey = Exclude<keyof FightInput, "slot">;

export const NO_INPUT: FightInput = {
  left: false, right: false, jump: false, light: false, heavy: false, block: false, dodge: false,
  sprint: false, throw: false, slot: -1,
};

// Throwing your weapon (a rock if you're bare-handed). Thrown weapons fly in
// an arc; where they land on the body matters: a spear through the head or
// chest kills outright.
const THROW: AttackSpec = { dmg: 0, windup: 9, active: 2, recover: 14, stamina: 16 };
const THROW_SPEED = 13;
const THROW_GRAVITY = 0.18;
const THROW_DMG: Record<ProjectileKind, number> = { arrow: 17, rock: 6, knife: 11, spear: 18, axe: 16, bow: 6 };
export type HitZone = "head" | "chest" | "body";

type AttackSpec = { dmg: number; windup: number; active: number; recover: number; stamina: number };
type WeaponSpec = {
  name: string;
  reach: number;
  light: AttackSpec;
  heavy: AttackSpec;
  ranged?: { speed: number; dmg: number };
};

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  fists: {
    name: "Fists", reach: 48,
    light: { dmg: 5, windup: 5, active: 4, recover: 9, stamina: 6 },
    heavy: { dmg: 11, windup: 14, active: 5, recover: 16, stamina: 18 },
  },
  knives: {
    name: "Knives", reach: 54,
    light: { dmg: 6, windup: 5, active: 3, recover: 9, stamina: 7 },
    heavy: { dmg: 12, windup: 12, active: 4, recover: 16, stamina: 18 },
  },
  spear: {
    name: "Spear", reach: 112,
    light: { dmg: 7, windup: 9, active: 5, recover: 14, stamina: 9 },
    heavy: { dmg: 16, windup: 19, active: 6, recover: 22, stamina: 22 },
  },
  axe: {
    name: "Axe", reach: 68,
    light: { dmg: 10, windup: 10, active: 5, recover: 14, stamina: 10 },
    heavy: { dmg: 23, windup: 22, active: 6, recover: 24, stamina: 26 },
  },
  bow: {
    name: "Bow", reach: 46,
    light: { dmg: 5, windup: 6, active: 4, recover: 10, stamina: 6 },
    heavy: { dmg: 0, windup: 20, active: 2, recover: 16, stamina: 20 },
    ranged: { speed: 14, dmg: 17 },
  },
};

export type FighterState =
  | "idle" | "walk" | "air" | "windup" | "active" | "recover"
  | "block" | "dodge" | "hitstun" | "dead" | "fled";

export type FighterSetup = {
  name: string;
  color: string;
  hp: number;
  weapon: WeaponId;
  weapons?: WeaponId[]; // everything they carry, to switch between
  skill: Skill;
  strength: number;
  speed: number;
  survival: number;
};

export type Fighter = {
  setup: FighterSetup;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  stamina: number;
  weapon: WeaponId; // what they're holding right now
  arms: WeaponId[]; // weapons still in hand (thrown ones are gone until picked up)
  knives: number; // throwing knives left
  state: FighterState;
  timer: number;
  attack: "light" | "heavy" | "throw" | null;
  hitDone: boolean;
  invuln: number;
  fleeTimer: number;
  hurt: number; // ticks since last hit, for flashing
  prev: FightInput;
  buffer: "light" | "heavy" | "dodge" | "throw" | null; // pressed while busy, fires when free
  bufferTtl: number;
};

export type ProjectileKind = "arrow" | "rock" | "knife" | "spear" | "axe" | "bow";
export type Projectile = { x: number; y: number; vx: number; vy?: number; owner: 0 | 1; dmg: number; ttl: number; kind: ProjectileKind };
export type GroundItem = { x: number; weapon: WeaponId };

export type SimEvent =
  | { type: "hit"; who: 0 | 1; x: number; y: number; dmg: number; heavy: boolean; zone?: HitZone; lethal?: boolean }
  | { type: "pickup"; who: 0 | 1 }
  | { type: "block"; who: 0 | 1; x: number; y: number }
  | { type: "miss"; who: 0 | 1; x: number; y: number }
  | { type: "shoot"; who: 0 | 1 }
  | { type: "swing"; who: 0 | 1; heavy: boolean }
  | { type: "throw"; who: 0 | 1 }
  | { type: "switch"; who: 0 | 1 }
  | { type: "ko"; who: 0 | 1 }
  | { type: "flee"; who: 0 | 1 }
  | { type: "time" };

export type FightResult = {
  winner: 0 | 1 | null;
  fled: 0 | 1 | null;
  hp: [number, number];
  reason: "ko" | "fled" | "time";
};

export type FightState = {
  tick: number;
  f: [Fighter, Fighter];
  projectiles: Projectile[];
  ground: GroundItem[];
  events: SimEvent[];
  result: FightResult | null;
};

// Weapons a fighter can switch between (bare hands always come last).
export function carriedWeapons(s: FighterSetup): WeaponId[] {
  return s.weapons ?? (s.weapon !== "fists" ? [s.weapon] : []);
}

function derived(s: FighterSetup, weapon: WeaponId = s.weapon) {
  const proficient =
    (s.skill === "fists" && weapon === "fists") || (s.skill as string) === weapon;
  return {
    dmgMult: (0.82 + 0.07 * s.strength) * (proficient ? 1.2 : 1),
    walk: 2.6 + 0.35 * s.speed,
    windupMult: 1.12 - 0.05 * s.speed,
    dmgTaken: 1.14 - 0.07 * s.survival,
    regen: 0.3 + 0.07 * s.survival,
    blockMult: s.skill === "fists" ? 0.1 : 0.18,
  };
}

export function createFight(a: FighterSetup, b: FighterSetup): FightState {
  const make = (setup: FighterSetup, x: number, facing: 1 | -1): Fighter => ({
    setup, x, y: 0, vx: 0, vy: 0, facing, hp: Math.max(1, setup.hp), stamina: 100, weapon: setup.weapon,
    arms: carriedWeapons(setup), knives: 3,
    state: "idle", timer: 0, attack: null, hitDone: false, invuln: 0, fleeTimer: 0,
    hurt: 999, prev: NO_INPUT, buffer: null, bufferTtl: 0,
  });
  return {
    tick: 0,
    f: [make(a, ARENA_W * 0.3, 1), make(b, ARENA_W * 0.7, -1)],
    projectiles: [],
    ground: [],
    events: [],
    result: null,
  };
}

const busy = (s: FighterState) =>
  s === "windup" || s === "active" || s === "recover" || s === "dodge" || s === "hitstun";

function damage(base: number, attacker: Fighter, target: Fighter) {
  return Math.max(1, Math.round(base * derived(attacker.setup, attacker.weapon).dmgMult * derived(target.setup).dmgTaken));
}

function applyHit(
  state: FightState, ai: 0 | 1, base: number, heavy: boolean, fromX: number, projectile = false,
  zone?: HitZone, lethal = false,
) {
  const attacker = state.f[ai];
  const ti = (1 - ai) as 0 | 1;
  const target = state.f[ti];
  const dir: 1 | -1 = target.x >= fromX ? 1 : -1;
  const hx = (fromX + target.x) / 2;
  const hy = target.y + 60;

  if (target.invuln > 0) {
    state.events.push({ type: "miss", who: ti, x: target.x, y: hy });
    return;
  }
  const facingAttack = target.facing === -dir;
  if (target.state === "block" && facingAttack) {
    const d = derived(target.setup);
    const dmg = Math.round(damage(base, attacker, target) * d.blockMult * (heavy ? 2.5 : 1));
    target.hp -= dmg;
    target.stamina -= heavy ? 28 : 10;
    target.vx = dir * (heavy ? 5 : 3);
    state.events.push({ type: "block", who: ti, x: hx, y: hy });
    if (target.stamina <= 0) {
      // Guard break
      target.stamina = 0;
      target.state = "hitstun";
      target.timer = 34;
      target.attack = null;
    }
  } else {
    const dmg = lethal ? Math.max(1, Math.ceil(target.hp)) : damage(base, attacker, target);
    target.hp -= dmg;
    target.state = "hitstun";
    target.timer = heavy ? 22 : projectile ? 14 : 12;
    target.attack = null;
    target.vx = dir * (heavy ? 7 : 3.5);
    if (target.y > 0 || heavy) target.vy = Math.max(target.vy, heavy ? 5 : 2);
    target.hurt = 0;
    state.events.push({ type: "hit", who: ti, x: hx, y: zone === "head" ? target.y + 104 : zone === "chest" ? target.y + 76 : hy, dmg, heavy, zone, lethal });
  }
  if (target.hp <= 0) {
    target.hp = 0;
    target.state = "dead";
    state.events.push({ type: "ko", who: ti });
    state.result = { winner: ai, fled: null, hp: [state.f[0].hp, state.f[1].hp], reason: "ko" };
  }
}

// Advance the fight by one tick. Mutates and returns the state.
export function step(state: FightState, inputs: [FightInput, FightInput]): FightState {
  state.events = [];
  if (state.result) return state;
  state.tick++;

  // Alternate who acts first each tick so neither side gets an edge.
  const order = (state.tick % 2 === 0 ? [0, 1] : [1, 0]) as (0 | 1)[];
  for (const i of order) {
    const me = state.f[i];
    const other = state.f[1 - i];
    const input = inputs[i];
    const rawPressed = (k: ButtonKey) => input[k] && !me.prev[k];
    const d = derived(me.setup, me.weapon);
    const weapon = WEAPONS[me.weapon];
    const specOf = (a: NonNullable<Fighter["attack"]>) => (a === "throw" ? THROW : weapon[a]);
    const grounded = me.y <= 0;
    me.hurt++;

    if (me.state === "dead" || me.state === "fled") continue;

    // Input buffer: an attack or dodge pressed while busy fires as soon as you're free.
    if (me.bufferTtl > 0) me.bufferTtl--;
    else me.buffer = null;
    for (const k of ["light", "heavy", "dodge", "throw"] as const) {
      if (rawPressed(k) && busy(me.state)) {
        me.buffer = k;
        me.bufferTtl = 12;
      }
    }
    const pressed = (k: ButtonKey) => {
      if (rawPressed(k)) return true;
      if (!busy(me.state) && me.buffer === k) {
        me.buffer = null;
        me.bufferTtl = 0;
        return true;
      }
      return false;
    };
    if (me.invuln > 0) me.invuln--;
    me.stamina = Math.min(100, me.stamina + (me.state === "block" ? d.regen * 0.4 : d.regen));

    switch (me.state) {
      case "hitstun":
        if (--me.timer <= 0) me.state = grounded ? "idle" : "air";
        break;
      case "windup":
        me.vx *= 0.6;
        if (--me.timer <= 0) {
          const spec = specOf(me.attack!);
          me.state = "active";
          me.timer = spec.active;
          me.hitDone = false;
          if (me.attack === "throw") {
            // Throw what's in your hand. Knives come in a set; the rest are gone until you pick them up.
            const w = me.weapon;
            const kind: ProjectileKind = w === "fists" ? "rock" : w === "knives" ? "knife" : w;
            state.projectiles.push({
              x: me.x + me.facing * 26, y: me.y + 84, vx: me.facing * THROW_SPEED, vy: 2.2,
              owner: i, dmg: THROW_DMG[kind], ttl: 120, kind,
            });
            if (w === "knives") me.knives--;
            if (w !== "fists" && (w !== "knives" || me.knives <= 0)) {
              me.arms = me.arms.filter((a) => a !== w);
              me.weapon = me.arms[0] ?? "fists";
            }
            state.events.push({ type: "throw", who: i });
            me.hitDone = true;
          } else if (me.attack === "heavy" && weapon.ranged) {
            state.projectiles.push({
              x: me.x + me.facing * 30, y: me.y + 70, vx: me.facing * weapon.ranged.speed,
              owner: i, dmg: weapon.ranged.dmg, ttl: 90, kind: "arrow",
            });
            state.events.push({ type: "shoot", who: i });
            me.hitDone = true;
          }
        }
        break;
      case "active": {
        const spec = specOf(me.attack!);
        if (!me.hitDone) {
          const dx = other.x - me.x;
          const inFront = Math.sign(dx) === me.facing || Math.abs(dx) < 10;
          if (
            inFront && Math.abs(dx) <= weapon.reach + BODY_W / 2 &&
            Math.abs(other.y - me.y) < 70 && other.state !== "dead" && other.state !== "fled"
          ) {
            me.hitDone = true;
            applyHit(state, i, spec.dmg, me.attack === "heavy", me.x);
          }
        }
        if (--me.timer <= 0) {
          me.state = "recover";
          me.timer = spec.recover;
        }
        break;
      }
      case "recover":
        me.vx *= 0.7;
        if (--me.timer <= 0) {
          me.state = "idle";
          me.attack = null;
        }
        break;
      case "dodge":
        if (--me.timer <= 0) me.state = grounded ? "idle" : "air";
        break;
      default: {
        // idle / walk / air / block: free to act
        const move = (input.right ? 1 : 0) - (input.left ? 1 : 0);
        if (input.block && grounded) {
          me.state = "block";
          me.vx *= 0.5;
        } else if (me.state === "block") {
          me.state = "idle";
        }

        // Switch to another carried weapon.
        const carried = carriedWeapons(me.setup);
        const pick = input.slot >= 0 ? carried[input.slot] ?? (input.slot === carried.length ? "fists" : undefined) : undefined;
        if (pick && pick !== me.weapon && (pick === "fists" || me.arms.includes(pick))) {
          me.weapon = pick;
          state.events.push({ type: "switch", who: i });
        }

        if (me.state !== "block") {
          const wantDodge = pressed("dodge");
          const wantHeavy = !wantDodge && pressed("heavy");
          const wantLight = !wantDodge && !wantHeavy && pressed("light");
          const wantThrow = !wantDodge && !wantHeavy && !wantLight && pressed("throw");
          const attack = wantHeavy ? "heavy" : wantLight ? "light" : wantThrow ? "throw" : null;
          if (wantDodge && grounded && me.stamina >= 20) {
            me.state = "dodge";
            me.timer = 18;
            me.invuln = 14;
            me.stamina -= 20;
            me.vx = (move || -me.facing) * 9;
          } else if (attack && me.stamina >= specOf(attack).stamina) {
            me.attack = attack;
            const spec = specOf(attack);
            me.stamina -= spec.stamina;
            me.state = "windup";
            me.timer = Math.max(2, Math.round(spec.windup * d.windupMult));
            me.vx *= 0.3;
            if (attack !== "throw") state.events.push({ type: "swing", who: i, heavy: attack === "heavy" });
          } else {
            if (pressed("jump") && grounded) me.vy = JUMP_V;
            const sprinting = input.sprint && move !== 0 && grounded && me.stamina > 5;
            if (sprinting) me.stamina -= d.regen + 0.45; // sprinting costs stamina
            if (move !== 0) me.vx = move * d.walk * (sprinting ? 1.5 : 1);
            else if (grounded) me.vx *= 0.6;
            me.state = me.y > 0 || me.vy > 0 ? "air" : move !== 0 ? "walk" : "idle";
          }
        }
      }
    }

    // Face the opponent whenever not committed to an action.
    if (!busy(me.state) && me.state !== "block") {
      me.facing = other.x >= me.x ? 1 : -1;
    }

    // Physics
    me.x += me.vx;
    me.y += me.vy;
    if (me.y > 0 || me.vy > 0) me.vy -= GRAVITY;
    if (me.y <= 0) {
      me.y = 0;
      me.vy = 0;
      if (me.state === "air") me.state = "idle";
    }
    if (me.state === "dodge" || me.state === "hitstun") me.vx *= 0.88;

    // Fleeing: hold against an arena edge to escape.
    const atLeft = me.x <= 0 && input.left;
    const atRight = me.x >= ARENA_W && input.right;
    me.x = Math.max(0, Math.min(ARENA_W, me.x));
    if ((atLeft || atRight) && !busy(me.state)) {
      if (++me.fleeTimer >= FLEE_TICKS) {
        me.state = "fled";
        state.events.push({ type: "flee", who: i });
        state.result = {
          winner: null, fled: i, hp: [state.f[0].hp, state.f[1].hp], reason: "fled",
        };
      }
    } else {
      me.fleeTimer = 0;
    }
    // Pick thrown weapons back up by walking over them.
    if (!busy(me.state) && me.y <= 0) {
      const gi = state.ground.findIndex((g) => Math.abs(g.x - me.x) < 26);
      if (gi >= 0) {
        const g = state.ground.splice(gi, 1)[0];
        if (g.weapon === "knives") me.knives = Math.min(3, me.knives + 1);
        if (!me.arms.includes(g.weapon)) me.arms = [...me.arms, g.weapon];
        if (me.weapon === "fists") me.weapon = g.weapon;
        state.events.push({ type: "pickup", who: i });
      }
    }
    me.prev = input;
  }

  // Keep bodies from overlapping.
  const [a, b] = state.f;
  const gap = b.x - a.x;
  if (Math.abs(gap) < BODY_W && Math.abs(a.y - b.y) < 60) {
    const push = (BODY_W - Math.abs(gap)) / 2;
    const s = gap >= 0 ? 1 : -1;
    a.x = Math.max(0, Math.min(ARENA_W, a.x - s * push));
    b.x = Math.max(0, Math.min(ARENA_W, b.x + s * push));
  }

  // Projectiles
  for (const p of state.projectiles) {
    p.x += p.vx;
    if (p.vy !== undefined) {
      p.y += p.vy;
      p.vy -= THROW_GRAVITY;
    }
    p.ttl--;
    const target = state.f[1 - p.owner];
    if (
      p.ttl > 0 && Math.abs(p.x - target.x) < 22 && p.y > target.y && p.y < target.y + 118 &&
      target.state !== "dead" && target.state !== "fled" && !state.result
    ) {
      p.ttl = 0;
      const rel = p.y - target.y;
      const zone: HitZone = rel >= 90 ? "head" : rel >= 58 ? "chest" : "body";
      const lethal = (p.kind === "spear" && zone !== "body") || (p.kind === "axe" && zone === "head");
      const mult = zone === "head" ? 1.8 : zone === "chest" ? 1.3 : 1;
      applyHit(state, p.owner, Math.round(p.dmg * mult), false, p.x - p.vx * 3, true, p.vy !== undefined ? zone : undefined, lethal);
    } else if (p.y <= 0 && p.vy !== undefined) {
      // It hit the dirt. Weapons stay there for anyone to grab.
      p.ttl = 0;
      if (p.kind !== "rock") {
        const weapon: WeaponId = p.kind === "knife" ? "knives" : (p.kind as WeaponId);
        state.ground.push({ x: Math.max(10, Math.min(ARENA_W - 10, p.x)), weapon });
      }
    }
  }
  state.projectiles = state.projectiles.filter((p) => p.ttl > 0 && p.x > -50 && p.x < ARENA_W + 50);

  if (!state.result && state.tick >= MAX_TICKS) {
    state.events.push({ type: "time" });
    state.result = { winner: null, fled: null, hp: [a.hp, b.hp], reason: "time" };
  }
  return state;
}

// A compact snapshot for sending over the network (authority -> other player).
export type Snapshot = {
  t: number;
  f: [number, number, number, number, number, string, number, string | null, number, number, string, string, number][];
  p: [number, number, number, string][];
  g?: [number, string][];
  e: SimEvent[];
  r: FightResult | null;
};

export function snapshot(state: FightState): Snapshot {
  return {
    t: state.tick,
    f: state.f.map((f) => [
      Math.round(f.x * 10) / 10, Math.round(f.y * 10) / 10, f.facing, f.hp, Math.round(f.stamina),
      f.state, f.timer, f.attack, f.fleeTimer, f.hurt, f.weapon, f.arms.join(","), f.knives,
    ]) as Snapshot["f"],
    p: state.projectiles.map((p) => [Math.round(p.x), Math.round(p.y), p.vx > 0 ? 1 : -1, p.kind]),
    g: state.ground.map((g) => [Math.round(g.x), g.weapon]),
    e: state.events,
    r: state.result,
  };
}

export function applySnapshot(state: FightState, s: Snapshot) {
  state.tick = s.t;
  s.f.forEach((v, i) => {
    const f = state.f[i];
    [f.x, f.y, f.facing, f.hp, f.stamina] = [v[0], v[1], v[2] as 1 | -1, v[3], v[4]];
    f.state = v[5] as FighterState;
    f.timer = v[6];
    f.attack = v[7] as Fighter["attack"];
    f.fleeTimer = v[8];
    f.hurt = v[9];
    if (v[10]) f.weapon = v[10] as WeaponId;
    if (typeof v[11] === "string") f.arms = v[11] ? (v[11].split(",") as WeaponId[]) : [];
    if (typeof v[12] === "number") f.knives = v[12];
  });
  state.projectiles = s.p.map(([x, y, dir, kind]) => ({
    x, y, vx: dir * 14, owner: 0, dmg: 0, ttl: 2, kind: (kind ?? "arrow") as ProjectileKind,
  }));
  state.ground = (s.g ?? []).map(([x, weapon]) => ({ x, weapon: weapon as WeaponId }));
  state.events = s.e;
  state.result = s.r;
}
