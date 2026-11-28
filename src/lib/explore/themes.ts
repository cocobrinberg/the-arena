// Each Games is played in one of four arenas, picked at random per game
// (from its id, so every player and the server agree). The zones work the
// same everywhere; only the look, the names and the dangers change.

import type { Zone } from "@/lib/game";

export type ArenaThemeId = "stadium" | "meadow" | "forest" | "island";

export type ArenaTheme = {
  id: ArenaThemeId;
  games: string; // which Games this arena is modelled on
  name: string;
  blurb: string;
  zoneNames: Record<Zone, string>;
  ground: Record<Zone, string>; // 3D ground tint per zone
  outside: string;
  horn: "gold" | "rubble";
  water: "river" | "ring"; // ring: salt water all around the horn
  wall: "field" | "stands";
  // How many of each obstacle per zone, as a multiple of the forest arena.
  trees: number;
  rocks: number;
  flowers: number;
  poison: number; // chance a food/berry spawn is poisoned
};

const FOREST_NAMES: Record<Zone, string> = {
  cornucopia: "the Cornucopia", forest: "the Forest", river: "the Lake", cliffs: "the Ravine", meadow: "the Fields", swamp: "the Marsh",
};

export const THEMES: Record<ArenaThemeId, ArenaTheme> = {
  stadium: {
    id: "stadium", games: "10th Games", name: "The Ruined Stadium",
    blurb: "A bombed-out stadium: rubble, broken pillars and nowhere to hide.",
    zoneNames: {
      cornucopia: "the Field", forest: "the Rubble", river: "the Flooded Tunnel", cliffs: "the Broken Stands",
      meadow: "the Open Turf", swamp: "the Wreckage",
    },
    ground: { cornucopia: "#9a8a6a", forest: "#7d746a", river: "#6f7468", cliffs: "#8a8378", meadow: "#8f8a5a", swamp: "#6a6558" },
    outside: "#4a4640", horn: "rubble", water: "river", wall: "stands",
    trees: 0.05, rocks: 2.2, flowers: 0, poison: 0.2,
  },
  meadow: {
    id: "meadow", games: "50th Games", name: "The Beautiful Meadow",
    blurb: "Gorgeous flowers, sweet fruit and clear water. Almost all of it is poison.",
    zoneNames: {
      cornucopia: "the Golden Horn", forest: "the Orchard", river: "the Sparkling Stream", cliffs: "the Volcano Ridge",
      meadow: "the Flower Meadow", swamp: "the Candy Bog",
    },
    ground: { cornucopia: "#c9b48a", forest: "#7fae4f", river: "#8cc067", cliffs: "#9c8a7c", meadow: "#a8d25a", swamp: "#7a9a55" },
    outside: "#5d8a3a", horn: "gold", water: "river", wall: "field",
    trees: 0.45, rocks: 0.6, flowers: 3, poison: 0.55,
  },
  forest: {
    id: "forest", games: "74th Games", name: "The Forest Arena",
    blurb: "Pine woods, a lake and open fields around the golden horn.",
    zoneNames: FOREST_NAMES,
    ground: { cornucopia: "#c9b48a", forest: "#5f8a4a", river: "#7aa860", cliffs: "#a39a8c", meadow: "#9cc25a", swamp: "#5e6b45" },
    outside: "#3d5a32", horn: "gold", water: "river", wall: "field",
    trees: 1, rocks: 1, flowers: 1, poison: 0.25,
  },
  island: {
    id: "island", games: "75th Games", name: "The Jungle Island",
    blurb: "The horn sits on an island in salt water, ringed by beach and thick jungle.",
    zoneNames: {
      cornucopia: "the Island", forest: "the Jungle", river: "the Beach", cliffs: "the Lightning Tree",
      meadow: "the Sand Spit", swamp: "the Fog Wall",
    },
    ground: { cornucopia: "#e3cf9a", forest: "#3f7a3a", river: "#dcc48c", cliffs: "#567a3f", meadow: "#d6c08a", swamp: "#4a6a44" },
    outside: "#2f5a3a", horn: "gold", water: "ring", wall: "field",
    trees: 1.6, rocks: 0.5, flowers: 0.4, poison: 0.3,
  },
};

const ORDER: ArenaThemeId[] = ["stadium", "meadow", "forest", "island"];

export function arenaTheme(gameId: string): ArenaTheme {
  let h = 2166136261;
  for (const ch of `theme:${gameId}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return THEMES[ORDER[(h >>> 0) % ORDER.length]];
}
