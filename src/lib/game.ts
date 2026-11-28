// Shared game types and settings, mirroring supabase/schema.sql + game.sql.

export type GameMode = "standard" | "quell";
export type Twist = "double_trouble" | "shrinking_arena" | "daily_feast" | "lone_wolves";
export type GameStatus = "lobby" | "reaping" | "training" | "arena" | "finished";
export type Phase = "reaping" | "bloodbath" | "day" | "night";
export type PhaseState = "choosing" | "resolving" | "fighting" | "recap";

export type ReapingSlot = {
  district: number;
  start: number; // ms after reaping_started_at
  reveal: number; // ms after start when names are shown
  perName: number; // ms between each name being read out
  volunteerUntil: number | null; // ms after reaping_started_at, null = no volunteers possible
  end: number; // ms after reaping_started_at
  tributeIds: string[];
};

export type ArenaEvent = { title: string; text: string; zones: Zone[] };

export type Game = {
  id: string;
  code: string;
  host_id: string;
  mode: GameMode;
  twist: Twist | null;
  per_district: number;
  status: GameStatus;
  day: number;
  phase: Phase;
  phase_state: PhaseState;
  winner_tribute_id: string | null;
  reaping: { schedule: ReapingSlot[]; total: number } | null;
  reaping_started_at: string | null;
  arena_event: ArenaEvent | null;
  closed_zones: Zone[];
  quiet_phases: number;
  created_at: string;
};

export type GameEntry = {
  game_id: string;
  user_id: string;
  display_name: string;
  district: number;
  joined_at: string;
};

export type Skill = "spear" | "knives" | "bow" | "fists" | "traps";
export type WeaponId = "fists" | "knives" | "spear" | "bow" | "axe";
// "tainted" is poisoned rations: it looks exactly like normal food.
export type ItemId = WeaponId | "food" | "tainted" | "water" | "medkit" | "snare" | "cloak";
export type Zone = "cornucopia" | "forest" | "river" | "cliffs" | "meadow" | "swamp";
export type Personality = "hunter" | "survivor" | "schemer";

export type SceneView = {
  id: string;
  title: string;
  text: string;
  choices: { id: string; label: string; hint?: string }[];
};

export type Tribute = {
  id: string;
  game_id: string;
  user_id: string | null;
  name: string;
  district: number;
  is_bot: boolean;
  volunteered: boolean;
  health: number;
  hunger: number;
  strength: number;
  speed: number;
  survival: number;
  skill: Skill;
  inventory: ItemId[];
  location: Zone | null;
  alive: boolean;
  kills: number;
  died_day: number | null;
  trained: boolean;
  has_chosen: boolean;
  ally_id: string | null;
  scene: SceneView | null;
  last_outcome: string | null;
  drawn_name: string | null;
  reap_order: number | null;
  killed_by: string | null;
  personality: Personality | null;
  place: number | null;
};

export type Fight = {
  id: string;
  game_id: string;
  day: number;
  phase: string;
  a_id: string;
  b_id: string;
  a_start_hp: number;
  b_start_hp: number;
  status: "pending" | "done";
  seed: number;
  winner_id: string | null;
  fled_id: string | null;
  a_hp: number | null;
  b_hp: number | null;
  summary: string | null;
  created_at: string;
  finished_at: string | null;
};

export type GameEvent = {
  id: number;
  game_id: string;
  day: number;
  phase: string;
  kind: "story" | "death" | "fight" | "arena" | "reaping" | "alliance" | "cannon";
  text: string;
  tribute_ids: string[];
  created_at: string;
};

export const DISTRICT_COUNT = 12;
export const DISTRICTS = Array.from({ length: DISTRICT_COUNT }, (_, i) => i + 1);
// Players don't pick a district: the Capitol assigns them at the reaping,
// and never sends more than this many players to the same district.
export const MAX_PLAYERS_PER_DISTRICT = 2;
export const MAX_PLAYERS = MAX_PLAYERS_PER_DISTRICT * DISTRICT_COUNT;

export const DISTRICT_COLORS = [
  "#f59e0b", "#ef4444", "#3b82f6", "#10b981", "#a855f7", "#ec4899",
  "#14b8a6", "#f97316", "#84cc16", "#06b6d4", "#eab308", "#94a3b8",
];

export const TWISTS: { id: Twist; name: string; description: string }[] = [
  {
    id: "double_trouble",
    name: "Double Trouble",
    description: "Four tributes are reaped from every district: 48 in the arena.",
  },
  {
    id: "shrinking_arena",
    name: "Shrinking Arena",
    description: "Each day a zone closes. Anyone caught inside takes damage.",
  },
  {
    id: "daily_feast",
    name: "Daily Feast",
    description: "Supplies drop at the center every day, pulling tributes into fights.",
  },
  {
    id: "lone_wolves",
    name: "Lone Wolves",
    description: "Alliances are forbidden. Trust no one.",
  },
];

// How many tributes each district sends, given the host's settings.
export function tributesPerDistrict(mode: GameMode, twist: Twist | null) {
  return mode === "quell" && twist === "double_trouble" ? 4 : 2;
}

export const SKILLS: { id: Skill; name: string; description: string }[] = [
  { id: "spear", name: "Spear", description: "Long reach. Keep enemies at a distance." },
  { id: "knives", name: "Knives", description: "Lightning fast strikes and combos." },
  { id: "bow", name: "Bow", description: "Shoot arrows from range with heavy attack." },
  { id: "fists", name: "Brawler", description: "Hits harder bare-handed and blocks better." },
  { id: "traps", name: "Trapper", description: "Better at snares, foraging and ambushes." },
];

export const ZONES: Record<Zone, { name: string; description: string }> = {
  cornucopia: { name: "the Cornucopia", description: "The golden horn at the center, piled with supplies." },
  forest: { name: "the Forest", description: "Dense pines, good cover, little food." },
  river: { name: "the River", description: "Fresh water and fish, but open banks." },
  cliffs: { name: "the Cliffs", description: "Rocky high ground with caves." },
  meadow: { name: "the Meadow", description: "Tall grass and berries, nowhere to hide." },
  swamp: { name: "the Swamp", description: "Fog, mud, and things that bite." },
};

export const ITEMS: Record<ItemId, { name: string; emoji: string; weapon?: boolean }> = {
  fists: { name: "Bare hands", emoji: "✊", weapon: true },
  knives: { name: "Throwing knives", emoji: "🔪", weapon: true },
  spear: { name: "Spear", emoji: "🔱", weapon: true },
  bow: { name: "Bow & arrows", emoji: "🏹", weapon: true },
  axe: { name: "Axe", emoji: "🪓", weapon: true },
  food: { name: "Rations", emoji: "🍖" },
  tainted: { name: "Rations", emoji: "🍖" },
  water: { name: "Water flask", emoji: "💧" },
  medkit: { name: "Medicine", emoji: "🩹" },
  snare: { name: "Snare wire", emoji: "🪢" },
  cloak: { name: "Camouflage cloak", emoji: "🧥" },
};

// The weapon a tribute fights with: their trained weapon if they carry it,
// otherwise their best carried weapon, otherwise fists.
export function fightingWeapon(t: Pick<Tribute, "skill" | "inventory">): WeaponId {
  const weapons = t.inventory.filter((i): i is WeaponId => !!ITEMS[i]?.weapon && i !== "fists");
  if (t.skill !== "traps" && t.skill !== "fists" && weapons.includes(t.skill)) return t.skill;
  const order: WeaponId[] = ["axe", "spear", "knives", "bow"];
  return order.find((w) => weapons.includes(w)) ?? "fists";
}

// The arena runs on a clock: each phase lasts this long, then the next one
// begins on its own. The phase's start time lives in games.reaping_started_at
// (the reaping is long over by then), so no database change is needed.
export const PHASE_SECONDS: Record<Phase, number> = { reaping: 0, bloodbath: 90, day: 180, night: 120 };
// A fight nobody finishes in this long is settled by the computer.
export const FIGHT_TIMEOUT_MS = 120_000;
export const POISON_DAMAGE = 30;

export function phaseEndsAt(game: Pick<Game, "phase" | "reaping_started_at">) {
  if (!game.reaping_started_at) return null;
  return Date.parse(game.reaping_started_at) + PHASE_SECONDS[game.phase] * 1000;
}

export function phaseLabel(phase: Phase, day: number) {
  if (phase === "bloodbath") return "The Bloodbath";
  if (phase === "day") return `Day ${day}`;
  if (phase === "night") return `Night ${day}`;
  return "The Reaping";
}
