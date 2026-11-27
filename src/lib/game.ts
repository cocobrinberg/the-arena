// Shared game types and settings, mirroring supabase/schema.sql.

export type GameMode = "standard" | "quell";
export type Twist = "double_trouble" | "shrinking_arena" | "daily_feast" | "lone_wolves";
export type GameStatus = "lobby" | "reaping" | "training" | "arena" | "finished";

export type Game = {
  id: string;
  code: string;
  host_id: string;
  mode: GameMode;
  twist: Twist | null;
  per_district: number;
  status: GameStatus;
  day: number;
  phase: "reaping" | "bloodbath" | "day" | "night";
  winner_tribute_id: string | null;
  created_at: string;
};

export type GameEntry = {
  game_id: string;
  user_id: string;
  display_name: string;
  district: number;
  joined_at: string;
};

export const DISTRICT_COUNT = 12;
export const DISTRICTS = Array.from({ length: DISTRICT_COUNT }, (_, i) => i + 1);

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
