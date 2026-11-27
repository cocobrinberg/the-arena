// The story library: every choose-your-own-adventure scene in the arena.
// Each phase, each tribute is dealt one scene that fits where they are and
// what shape they're in. Choices may roll a stat check; the outcome changes
// health, hunger, items, location, and how likely they are to find (or be
// found by) another tribute.

import type { Game, ItemId, Phase, Skill, Tribute, Zone } from "@/lib/game";
import { ZONES } from "@/lib/game";

export type Outcome = {
  text: string; // what the player reads ("You ...")
  log?: string; // optional public line, "{name}" is replaced
  hp?: number;
  hunger?: number;
  gain?: ItemId | "weapon" | "supply";
  use?: ItemId;
  move?: Zone | "random" | "safe";
  seek?: number; // 0..1: how hard you go looking for someone to fight
  exposure?: number; // 0..1: how easy you are to find (default 0.5)
  ally?: boolean; // looking for an ally
  betray?: boolean; // attack your ally
  cause?: string; // what killed you, if this outcome does
};

export type Check = { stat: "strength" | "speed" | "survival"; dc: number; skill?: Skill };

export type Choice = {
  id: string;
  label: string;
  hint?: string;
  tag: "aggressive" | "balanced" | "cautious";
  requires?: (ctx: SceneContext) => boolean;
  check?: Check;
  success: Outcome;
  fail?: Outcome;
};

export type SceneContext = {
  t: Tribute;
  game: Game;
  zone: Zone;
  ally: Tribute | null;
  aliveCount: number;
  feast: boolean;
  finale: boolean;
  zoneClosing: boolean;
  eventHere: boolean;
};

export type Scene = {
  id: string;
  phases: Exclude<Phase, "reaping">[];
  zones?: Zone[];
  when?: (ctx: SceneContext) => boolean;
  weight?: number | ((ctx: SceneContext) => number);
  title: string;
  text: string | ((ctx: SceneContext) => string);
  choices: Choice[];
};

const has = (item: ItemId) => (ctx: SceneContext) => ctx.t.inventory.includes(item);
const zoneName = (ctx: SceneContext) => ZONES[ctx.zone].name;

export const SCENES: Scene[] = [
  // ------------------------------------------------------------------ BLOODBATH
  {
    id: "gong",
    phases: ["bloodbath"],
    title: "The Gong",
    text:
      "Sixty seconds on the metal plate. The golden horn glitters fifty paces ahead, ringed with packs, " +
      "blades and water. Tributes on every side are already crouched to run. The gong sounds.",
    choices: [
      {
        id: "horn", label: "Sprint for the horn", hint: "Speed check · best loot, most danger", tag: "aggressive",
        check: { stat: "speed", dc: 7 },
        success: {
          text: "You reach the horn first and tear a weapon and a pack from the pile before anyone else arrives.",
          gain: "weapon", seek: 0.6, exposure: 0.9, log: "{name} reached the Cornucopia first and came away armed.",
        },
        fail: {
          text: "Someone slams into you at the horn. You wrench free with a pack, bleeding from the shoulder.",
          hp: -15, gain: "supply", seek: 0.3, exposure: 0.9,
        },
      },
      {
        id: "pack", label: "Grab the nearest pack and run", hint: "Speed check · some loot", tag: "balanced",
        check: { stat: "speed", dc: 5 },
        success: { text: "You snatch a pack from the grass and are gone before anyone notices.", gain: "supply", move: "random", exposure: 0.4 },
        fail: { text: "A thrown blade grazes your arm as you scoop up a pack and flee.", hp: -8, gain: "supply", move: "random", exposure: 0.4 },
      },
      {
        id: "flee", label: "Run straight for the trees", hint: "Safe · no loot", tag: "cautious",
        success: { text: "You don't look back. The screams fade as the pines swallow you.", move: "forest", exposure: 0.2 },
      },
    ],
  },
  {
    id: "gong-weapon",
    phases: ["bloodbath"],
    weight: 0.6,
    title: "A Glint in the Grass",
    text:
      "The gong sounds. Halfway between you and the horn, something long and metal glints in the grass. " +
      "The tribute to your left has seen it too.",
    choices: [
      {
        id: "race", label: "Race them for it", hint: "Strength check · fight for the weapon", tag: "aggressive",
        check: { stat: "strength", dc: 6 },
        success: { text: "You get there first and come up swinging. They think better of it.", gain: "weapon", seek: 0.8, exposure: 0.8 },
        fail: { text: "They hit you first. You stagger away empty-handed.", hp: -12, seek: 0.5, exposure: 0.8 },
      },
      {
        id: "edge", label: "Skirt the edge and grab supplies", hint: "Survival check", tag: "balanced",
        check: { stat: "survival", dc: 5 },
        success: { text: "While they fight, you collect a bag of supplies from the outer ring.", gain: "supply", move: "random", exposure: 0.5 },
        fail: { text: "You trip over a body and come up with nothing but bruises.", hp: -5, move: "random", exposure: 0.5 },
      },
      {
        id: "river", label: "Break for the river", hint: "Safe · water", tag: "cautious",
        success: { text: "You run until you hear water, then fill your hands and drink.", move: "river", gain: "water", exposure: 0.3 },
      },
    ],
  },

  // ------------------------------------------------------------------ SPECIAL
  {
    id: "finale",
    phases: ["day", "night"],
    when: (c) => c.finale,
    weight: 1000,
    title: "The Final Hours",
    text: (c) =>
      `A deafening horn echoes across the arena. The ground trembles and the outer zones begin to flood. ` +
      `Every road now leads back to the Cornucopia. ${c.aliveCount} tributes remain.`,
    choices: [
      {
        id: "charge", label: "Charge the horn and end this", hint: "Hunt the others", tag: "aggressive",
        success: { text: "You stride into the open. Let them come.", move: "cornucopia", seek: 1, exposure: 1 },
      },
      {
        id: "ambush", label: "Wait in ambush at the edge", hint: "Speed check · strike first", tag: "balanced",
        check: { stat: "speed", dc: 6 },
        success: { text: "You find a perfect angle on the clearing and wait.", move: "cornucopia", seek: 0.8, exposure: 0.4, hp: 5 },
        fail: { text: "The ground gives way under you. You limp into the clearing, exposed.", move: "cornucopia", seek: 0.6, exposure: 0.9, hp: -8 },
      },
      {
        id: "patch", label: "Patch yourself up first", hint: "Heal a little", tag: "cautious",
        success: { text: "You bind your wounds with shaking hands, then walk toward the horn.", move: "cornucopia", hp: 12, seek: 0.3, exposure: 0.7 },
      },
    ],
  },
  {
    id: "closing",
    phases: ["day", "night"],
    when: (c) => c.zoneClosing,
    weight: 500,
    title: "The Walls Close In",
    text: (c) =>
      `A wall of shimmering heat is sweeping across ${zoneName(c)}. Anything it touches withers. ` +
      `You have minutes to get out.`,
    choices: [
      {
        id: "center", label: "Run toward the center", hint: "Safe, but crowded", tag: "aggressive",
        success: { text: "You outrun the wall and stumble into the open near the horn.", move: "cornucopia", exposure: 0.8, seek: 0.4 },
      },
      {
        id: "path", label: "Find another way out", hint: "Survival check", tag: "balanced",
        check: { stat: "survival", dc: 6 },
        success: { text: "You find a gap in the rocks and slip into untouched ground.", move: "safe", exposure: 0.4 },
        fail: { text: "The heat catches your back as you escape.", move: "safe", hp: -15, exposure: 0.5, cause: "the closing walls" },
      },
      {
        id: "dig", label: "Dig in and wait it out", hint: "Strength check · risky", tag: "cautious",
        check: { stat: "strength", dc: 8 },
        success: { text: "You claw a hollow into the earth and the wall rolls over you. Scorched, but alive.", hp: -10, move: "safe", exposure: 0.2, cause: "the closing walls" },
        fail: { text: "The heat is unbearable. You crawl out, burned badly.", hp: -30, move: "safe", exposure: 0.3, cause: "the closing walls" },
      },
    ],
  },
  {
    id: "event",
    phases: ["day", "night"],
    when: (c) => c.eventHere,
    weight: 300,
    title: "The Gamemakers Strike",
    text: (c) => `${c.game.arena_event?.title ?? "Disaster"}! ${c.game.arena_event?.text ?? ""}`,
    choices: [
      {
        id: "run", label: "Run for it", hint: "Speed check", tag: "balanced",
        check: { stat: "speed", dc: 6 },
        success: { text: "You outrun it, lungs burning, into another part of the arena.", move: "safe", exposure: 0.6 },
        fail: { text: "It catches you before you get clear.", hp: -22, move: "safe", exposure: 0.6, cause: "the Gamemakers' trap" },
      },
      {
        id: "shelter", label: "Find shelter and endure", hint: "Survival check", tag: "cautious",
        check: { stat: "survival", dc: 6 },
        success: { text: "You find shelter and wait until it passes.", hp: -4, exposure: 0.2 },
        fail: { text: "Your shelter fails. You barely survive.", hp: -28, exposure: 0.3, cause: "the Gamemakers' trap" },
      },
      {
        id: "chaos", label: "Use the chaos to hunt", hint: "Strength check · find someone fleeing", tag: "aggressive",
        check: { stat: "strength", dc: 7 },
        success: { text: "Others are fleeing blind. You move against the current, looking for one of them.", hp: -8, seek: 0.9, exposure: 0.7, cause: "the Gamemakers' trap" },
        fail: { text: "You push too far and get caught in it.", hp: -25, seek: 0.5, exposure: 0.7, cause: "the Gamemakers' trap" },
      },
    ],
  },
  {
    id: "feast",
    phases: ["day"],
    when: (c) => c.feast,
    weight: (c) => (c.game.twist === "daily_feast" ? 5 : 60),
    title: "The Feast",
    text:
      "Trumpets. A voice booms across the arena: at dawn, a feast at the Cornucopia. " +
      "Each of you will find something you desperately need. A table rises from the ground, piled with packs.",
    choices: [
      {
        id: "dash", label: "Race to the table", hint: "Speed check · medicine and a weapon", tag: "aggressive",
        check: { stat: "speed", dc: 7 },
        success: { text: "You snatch two packs and dive away. Inside: medicine and a weapon.", gain: "medkit", move: "cornucopia", seek: 0.6, exposure: 1, hp: 10 },
        fail: { text: "You get one pack, but you've been seen.", gain: "supply", move: "cornucopia", seek: 0.5, exposure: 1 },
      },
      {
        id: "watch", label: "Watch from cover and strike", hint: "Pick off a tribute coming back", tag: "balanced",
        success: { text: "You settle into the brush near the horn, watching who comes and goes.", move: "cornucopia", seek: 0.8, exposure: 0.4 },
      },
      {
        id: "skip", label: "It's a trap. Stay away", hint: "Safe", tag: "cautious",
        success: { text: "You stay hidden while the others gamble with their lives.", exposure: 0.15, hunger: 5 },
      },
    ],
  },
  {
    id: "betrayal",
    phases: ["night"],
    when: (c) => !!c.ally,
    weight: 3,
    title: "Your Ally Sleeps",
    text: (c) =>
      `${c.ally?.name} is asleep beside the embers, breathing slow. Their pack is right there. ` +
      `So is their throat. Only ${c.aliveCount} of you are left, and there can only be one victor.`,
    choices: [
      {
        id: "watch", label: "Keep watch so they can rest", hint: "Loyalty · heal a little", tag: "cautious",
        success: { text: "You keep watch through the night. Toward dawn they wake and take a turn.", hp: 10, exposure: 0.3 },
      },
      {
        id: "sleep", label: "Sleep too", hint: "Heal, but less guarded", tag: "balanced",
        success: { text: "You sleep deeply for the first time since the arena.", hp: 16, exposure: 0.55 },
      },
      {
        id: "betray", label: "End the alliance. Now.", hint: "Attack your ally", tag: "aggressive",
        success: { text: "You rise silently and reach for your weapon.", betray: true, exposure: 0.5 },
      },
    ],
  },

  // ------------------------------------------------------------------ CONDITIONS
  {
    id: "wounds",
    phases: ["day", "night"],
    when: (c) => c.t.health < 55,
    weight: 4,
    title: "Fever",
    text: "Your wound has turned an angry red and the heat of it pulses with your heartbeat. If you do nothing, this could kill you.",
    choices: [
      {
        id: "medicine", label: "Use your medicine", hint: "Heal a lot", tag: "cautious",
        requires: has("medkit"),
        success: { text: "The salve is cool and the pain recedes almost at once.", hp: 35, use: "medkit", exposure: 0.3 },
      },
      {
        id: "clean", label: "Clean it in running water", hint: "Survival check", tag: "balanced",
        check: { stat: "survival", dc: 6 },
        success: { text: "You scrub the wound clean and bind it tight. The fever breaks by nightfall.", hp: 18, exposure: 0.5 },
        fail: { text: "The water is filthy. The wound gets worse.", hp: -8, exposure: 0.5, cause: "infection" },
      },
      {
        id: "rest", label: "Lie still and rest", hint: "Heal a little", tag: "cautious",
        success: { text: "You lie still for hours, sweating it out.", hp: 10, exposure: 0.35, hunger: 6 },
      },
    ],
  },
  {
    id: "hunger",
    phases: ["day", "night"],
    when: (c) => c.t.hunger >= 50,
    weight: 4,
    title: "Hunger",
    text: "Your stomach has stopped growling. Now it just aches. Your hands shake when you lift them.",
    choices: [
      {
        id: "eat", label: "Eat your rations", hint: "Removes hunger", tag: "cautious",
        requires: has("food"),
        success: { text: "You force yourself to eat slowly. Strength seeps back into your limbs.", hunger: -55, use: "food", hp: 5, exposure: 0.3 },
      },
      {
        id: "hunt", label: "Set snares and hunt", hint: "Survival check · trappers excel", tag: "balanced",
        check: { stat: "survival", dc: 6, skill: "traps" },
        success: { text: "A rabbit, then another. You eat well tonight.", hunger: -45, exposure: 0.5 },
        fail: { text: "Hours of waiting, nothing to show for it.", hunger: 8, exposure: 0.5 },
      },
      {
        id: "raid", label: "Raid someone else's camp", hint: "Hunt a tribute for their food", tag: "aggressive",
        success: { text: "You follow the smell of cooking meat.", seek: 0.9, exposure: 0.6, hunger: -10 },
      },
    ],
  },
  {
    id: "signal",
    phases: ["day"],
    when: (c) => !c.ally && c.game.twist !== "lone_wolves" && c.aliveCount > 4,
    weight: 2,
    title: "A Stranger's Signal",
    text:
      "A low whistle, three notes, from the brush nearby. Then a voice: \"I'm not armed. " +
      "Two of us could last longer than one.\"",
    choices: [
      {
        id: "answer", label: "Whistle back", hint: "Form an alliance", tag: "balanced",
        success: { text: "You answer. Whoever they are, you won't be alone tonight.", ally: true, exposure: 0.6 },
      },
      {
        id: "ignore", label: "Slip away silently", hint: "Safe", tag: "cautious",
        success: { text: "You back away. In here, trust is just another way to die.", move: "random", exposure: 0.25 },
      },
      {
        id: "ambush", label: "Pretend to agree, then strike", hint: "Hunt them", tag: "aggressive",
        success: { text: "You call out warmly, your weapon hidden behind your back.", seek: 1, exposure: 0.6 },
      },
    ],
  },
  {
    id: "parachute",
    phases: ["day", "night"],
    weight: 0.6,
    title: "A Silver Parachute",
    text:
      "A soft chime from above. A silver parachute drifts down and lands at your feet. " +
      "Someone out there is watching, and they're on your side. Inside is a card: choose one.",
    choices: [
      {
        id: "medicine", label: "Medicine", hint: "Heal now", tag: "cautious",
        success: { text: "Medicine. You use some now and save the rest.", hp: 20, gain: "medkit", exposure: 0.3 },
      },
      {
        id: "food", label: "A hot meal", hint: "Removes hunger", tag: "balanced",
        success: { text: "A hot meal, still steaming. You could cry.", hunger: -60, hp: 5, exposure: 0.3 },
      },
      {
        id: "weapon", label: "A weapon", hint: "Get armed", tag: "aggressive",
        success: { text: "A weapon, perfectly balanced. Someone wants a show.", gain: "weapon", seek: 0.4, exposure: 0.4 },
      },
    ],
  },
  {
    id: "tracks",
    phases: ["day"],
    weight: 1.5,
    title: "Footprints",
    text: (c) => `Fresh footprints cross the trail in ${zoneName(c)}. Someone passed here less than an hour ago, and they were limping.`,
    choices: [
      {
        id: "follow", label: "Follow the tracks", hint: "Hunt them down", tag: "aggressive",
        success: { text: "You follow the trail, every sense sharpened.", seek: 1, exposure: 0.6 },
      },
      {
        id: "snare", label: "Set a snare on the trail", hint: "Survival check · trappers excel", tag: "balanced",
        check: { stat: "survival", dc: 6, skill: "traps" },
        success: { text: "You rig a snare and wait above it. Something will come.", seek: 0.6, exposure: 0.25, hunger: -10 },
        fail: { text: "The wire snaps back and cuts your hand.", hp: -6, exposure: 0.4 },
      },
      {
        id: "cover", label: "Cover your own tracks and go", hint: "Hide", tag: "cautious",
        success: { text: "You brush out your trail and head the other way.", move: "random", exposure: 0.15 },
      },
    ],
  },

  // ------------------------------------------------------------------ ZONES (day)
  {
    id: "smoke",
    phases: ["day"],
    zones: ["forest"],
    title: "Smoke Through the Pines",
    text: "A thin line of smoke rises through the pines, maybe two hundred paces away. Someone has been careless.",
    choices: [
      {
        id: "sneak", label: "Sneak toward the smoke", hint: "Find them", tag: "aggressive",
        success: { text: "You creep from trunk to trunk toward the smoke.", seek: 0.9, exposure: 0.5 },
      },
      {
        id: "steal", label: "Wait for them to leave and loot the camp", hint: "Speed check", tag: "balanced",
        check: { stat: "speed", dc: 6 },
        success: { text: "They leave to fetch water. You're in and out of their camp in seconds.", gain: "supply", exposure: 0.4 },
        fail: { text: "They come back early and see you.", seek: 0.7, exposure: 0.9 },
      },
      {
        id: "avoid", label: "Head the other way", hint: "Safe", tag: "cautious",
        success: { text: "You put as much forest as you can between you and that fire.", move: "random", exposure: 0.3, hunger: 4 },
      },
    ],
  },
  {
    id: "pines",
    phases: ["day"],
    zones: ["forest"],
    title: "High Branches",
    text: "The pines here are ancient, their lowest branches far above your head. From up there you could see half the arena.",
    choices: [
      {
        id: "climb", label: "Climb and scout", hint: "Speed check", tag: "balanced",
        check: { stat: "speed", dc: 6 },
        success: { text: "From the top you spot a tribute alone near the river, and a stash nobody has found yet.", gain: "supply", seek: 0.5, exposure: 0.2 },
        fail: { text: "A branch snaps. You fall hard.", hp: -12, exposure: 0.5 },
      },
      {
        id: "nest", label: "Build a nest and rest", hint: "Heal", tag: "cautious",
        success: { text: "You lash yourself to a branch and sleep, safe from anything on the ground.", hp: 12, exposure: 0.1, hunger: 6 },
      },
      {
        id: "hunt", label: "Hunt squirrels with your weapon", hint: "Strength check", tag: "aggressive",
        check: { stat: "strength", dc: 6, skill: "bow" },
        success: { text: "You bring down two. Not much meat, but it's something.", hunger: -30, exposure: 0.5 },
        fail: { text: "Too slow. They scatter.", hunger: 6, exposure: 0.5 },
      },
    ],
  },
  {
    id: "fish",
    phases: ["day"],
    zones: ["river"],
    title: "Fish in the Shallows",
    text: "Silver fish dart through the shallows. The water is cold and clear, and the banks are wide open in both directions.",
    choices: [
      {
        id: "spear", label: "Spear them", hint: "Strength check · spear users excel", tag: "balanced",
        check: { stat: "strength", dc: 6, skill: "spear" },
        success: { text: "Three fish. You eat one raw and wrap the others.", hunger: -40, gain: "food", exposure: 0.7 },
        fail: { text: "You're soaked and empty-handed.", hunger: 5, exposure: 0.7 },
      },
      {
        id: "drink", label: "Fill your flask and move on", hint: "Safe", tag: "cautious",
        success: { text: "You drink deep, fill your flask, and slip back into the reeds.", gain: "water", hunger: -10, move: "random", exposure: 0.3 },
      },
      {
        id: "wait", label: "Hide in the reeds and wait for others to drink", hint: "Ambush", tag: "aggressive",
        success: { text: "Everyone needs water eventually. You wait.", seek: 0.85, exposure: 0.3 },
      },
    ],
  },
  {
    id: "rapids",
    phases: ["day"],
    zones: ["river"],
    weight: 0.7,
    title: "The Rapids",
    text: "Downstream the river narrows into white rapids. Something is snagged on a rock in the middle: a pack, still sealed.",
    choices: [
      {
        id: "wade", label: "Wade out for the pack", hint: "Strength check", tag: "aggressive",
        check: { stat: "strength", dc: 7 },
        success: { text: "The current fights you every step, but the pack is yours.", gain: "weapon", exposure: 0.6 },
        fail: { text: "The rapids sweep you downstream and smash you against the rocks.", hp: -18, move: "swamp", exposure: 0.5, cause: "drowning" },
      },
      {
        id: "line", label: "Hook it with a branch", hint: "Survival check", tag: "balanced",
        check: { stat: "survival", dc: 6 },
        success: { text: "Patience. A long branch, a careful angle, and the pack drifts to shore.", gain: "supply", exposure: 0.5 },
        fail: { text: "It slips free and vanishes downstream.", exposure: 0.5, hunger: 4 },
      },
      {
        id: "leave", label: "Not worth dying for", hint: "Safe", tag: "cautious",
        success: { text: "You leave it and follow the bank upstream.", exposure: 0.4, hunger: 4 },
      },
    ],
  },
  {
    id: "cave",
    phases: ["day"],
    zones: ["cliffs"],
    title: "The Cave",
    text: "A narrow cave mouth opens in the rock face. Cool air flows out of it. Bones are scattered near the entrance.",
    choices: [
      {
        id: "shelter", label: "Shelter just inside the entrance", hint: "Heal, hidden", tag: "cautious",
        success: { text: "You wedge yourself into a cleft and rest. No one would find you here.", hp: 14, exposure: 0.1, hunger: 6 },
      },
      {
        id: "explore", label: "Explore deeper", hint: "Survival check", tag: "balanced",
        check: { stat: "survival", dc: 7 },
        success: { text: "Deep inside, a dead tribute's stash from some earlier Games, still sealed.", gain: "medkit", exposure: 0.2 },
        fail: { text: "Something lives down here. You escape with claw marks down your arm.", hp: -16, exposure: 0.5, cause: "a cave beast" },
      },
      {
        id: "ridge", label: "Climb to the ridge and look for prey", hint: "Hunt", tag: "aggressive",
        success: { text: "From the ridge you spot movement below and start down after it.", seek: 0.8, exposure: 0.6 },
      },
    ],
  },
  {
    id: "rockslide",
    phases: ["day"],
    zones: ["cliffs"],
    weight: 0.7,
    title: "Loose Stones",
    text: "The path along the cliff face is crumbling. Below you, another tribute is resting against a boulder, unaware.",
    choices: [
      {
        id: "drop", label: "Start a rockslide onto them", hint: "Strength check", tag: "aggressive",
        check: { stat: "strength", dc: 6 },
        success: { text: "You heave the stones loose and scramble down after them to finish the job.", seek: 1, exposure: 0.6 },
        fail: { text: "You lose your footing and slide down with the rocks.", hp: -14, seek: 0.6, exposure: 0.9 },
      },
      {
        id: "pass", label: "Pass by quietly", hint: "Speed check", tag: "cautious",
        check: { stat: "speed", dc: 5 },
        success: { text: "You pick your way along the ledge without a sound.", exposure: 0.2, move: "random" },
        fail: { text: "A stone clatters down. They look up and see you.", exposure: 0.9 },
      },
      {
        id: "watch", label: "Watch and learn their habits", hint: "Rest and observe", tag: "balanced",
        success: { text: "You watch them for an hour. Right-handed, favors a bad leg, sleeps light.", hp: 6, exposure: 0.3, hunger: 5 },
      },
    ],
  },
  {
    id: "berries",
    phases: ["day"],
    zones: ["meadow"],
    title: "Berries",
    text: "A bush heavy with dark berries stands alone in the tall grass. You're fairly sure you've seen them before. Fairly.",
    choices: [
      {
        id: "eat", label: "Eat a handful", hint: "Survival check", tag: "balanced",
        check: { stat: "survival", dc: 6, skill: "traps" },
        success: { text: "Sweet and safe. You eat until you're full and pocket the rest.", hunger: -45, gain: "food", exposure: 0.6 },
        fail: { text: "Bitter. Wrong. You spit them out, but your throat is already closing.", hp: -25, exposure: 0.6, cause: "poison berries" },
      },
      {
        id: "keep", label: "Collect them for later", hint: "Could be useful", tag: "cautious",
        success: { text: "You fill a pocket. Food, or poison: either one might come in handy.", gain: "food", exposure: 0.5 },
      },
      {
        id: "bait", label: "Leave them as bait and wait in the grass", hint: "Ambush", tag: "aggressive",
        success: { text: "You flatten yourself in the grass. Hungry tributes will come.", seek: 0.8, exposure: 0.35 },
      },
    ],
  },
  {
    id: "open",
    phases: ["day"],
    zones: ["meadow"],
    title: "Nowhere to Hide",
    text: "The meadow stretches out flat in every direction. You can see for miles, which means anyone can see you.",
    choices: [
      {
        id: "run", label: "Run for cover", hint: "Speed check", tag: "cautious",
        check: { stat: "speed", dc: 5 },
        success: { text: "You reach the tree line without being spotted.", move: "forest", exposure: 0.3 },
        fail: { text: "Halfway across, you see someone watching you.", move: "forest", exposure: 0.8 },
      },
      {
        id: "crawl", label: "Crawl through the tall grass", hint: "Slow but hidden", tag: "balanced",
        success: { text: "It takes hours, but no one sees you.", exposure: 0.2, hunger: 8 },
      },
      {
        id: "stand", label: "Stand tall and let them come", hint: "Draw a fight", tag: "aggressive",
        success: { text: "You plant your feet in the open. Come and get me.", seek: 0.7, exposure: 1 },
      },
    ],
  },
  {
    id: "fog",
    phases: ["day"],
    zones: ["swamp"],
    title: "The Fog",
    text: "A thick fog rolls in over the swamp until you can't see your own hands. Somewhere close, water splashes.",
    choices: [
      {
        id: "wade", label: "Wade out of the swamp", hint: "Survival check", tag: "cautious",
        check: { stat: "survival", dc: 6 },
        success: { text: "You navigate by the feel of the ground and emerge onto dry land.", move: "random", exposure: 0.3 },
        fail: { text: "Something in the water bites. Leeches, at least you hope so.", hp: -12, move: "random", exposure: 0.4, cause: "the swamp" },
      },
      {
        id: "still", label: "Stand still and wait", hint: "Hide", tag: "balanced",
        success: { text: "You barely breathe until the fog lifts.", exposure: 0.15, hunger: 6 },
      },
      {
        id: "stalk", label: "Stalk the splashing", hint: "Hunt", tag: "aggressive",
        success: { text: "You move toward the sound, slow and silent.", seek: 0.9, exposure: 0.4 },
      },
    ],
  },
  {
    id: "horn",
    phases: ["day"],
    zones: ["cornucopia"],
    title: "Return to the Horn",
    text: "The Cornucopia is quiet now. Bodies were taken away by hovercraft, but some supplies still lie scattered across the plain.",
    choices: [
      {
        id: "raid", label: "Raid the leftovers", hint: "Loot, exposed", tag: "aggressive",
        success: { text: "You pick through the leftovers and find something useful.", gain: "weapon", seek: 0.4, exposure: 0.9 },
      },
      {
        id: "watch", label: "Watch from cover", hint: "Ambush anyone who comes", tag: "balanced",
        success: { text: "You hide inside the mouth of the horn and wait.", seek: 0.7, exposure: 0.35 },
      },
      {
        id: "leave", label: "Leave for the wilds", hint: "Safe", tag: "cautious",
        success: { text: "Too obvious. You head out into the arena.", move: "random", exposure: 0.3 },
      },
    ],
  },

  // ------------------------------------------------------------------ NIGHT
  {
    id: "cold",
    phases: ["night"],
    title: "Cold Night",
    text: (c) => `Night falls hard over ${zoneName(c)}. Your breath fogs. Your fingers are going numb.`,
    choices: [
      {
        id: "fire", label: "Light a small fire", hint: "Heal, but visible", tag: "aggressive",
        success: { text: "The warmth is glorious. So is the glow, for anyone looking.", hp: 12, exposure: 0.95 },
      },
      {
        id: "cloak", label: "Wrap up in your cloak", hint: "Hidden and warm", tag: "cautious",
        requires: has("cloak"),
        success: { text: "Your camouflage cloak keeps you warm and invisible.", hp: 10, exposure: 0.05 },
      },
      {
        id: "tree", label: "Climb a tree and sleep there", hint: "Speed check", tag: "balanced",
        check: { stat: "speed", dc: 5 },
        success: { text: "You wedge yourself into a fork high up and sleep in fits.", hp: 6, exposure: 0.15 },
        fail: { text: "You slip on the way up and land badly.", hp: -8, exposure: 0.5 },
      },
      {
        id: "shiver", label: "Shiver in the dark", hint: "Hidden, but cold", tag: "cautious",
        success: { text: "A long, miserable night. But no one finds you.", hp: -3, exposure: 0.2 },
      },
    ],
  },
  {
    id: "night-hunt",
    phases: ["night"],
    title: "Darkness",
    text: "The anthem has played and the faces of the fallen have faded from the sky. The arena is silent. Perfect for hunting, or hiding.",
    choices: [
      {
        id: "stalk", label: "Hunt under cover of darkness", hint: "Seek a fight", tag: "aggressive",
        success: { text: "You move through the dark, listening for breathing.", seek: 0.9, exposure: 0.45 },
      },
      {
        id: "hide", label: "Stay hidden until dawn", hint: "Safe", tag: "cautious",
        success: { text: "You don't move all night.", exposure: 0.15, hp: 4 },
      },
      {
        id: "move", label: "Travel to a new area while it's dark", hint: "Survival check", tag: "balanced",
        check: { stat: "survival", dc: 5 },
        success: { text: "You cover ground silently and make camp somewhere new.", move: "random", exposure: 0.3 },
        fail: { text: "You get lost and stumble into a ravine.", move: "random", hp: -10, exposure: 0.5 },
      },
    ],
  },
  {
    id: "eyes",
    phases: ["night"],
    zones: ["swamp", "forest"],
    title: "Eyes in the Dark",
    text: "Two points of green light, low to the ground, unblinking. Then four. Then six. Something is circling you.",
    choices: [
      {
        id: "fight", label: "Stand your ground", hint: "Strength check", tag: "aggressive",
        check: { stat: "strength", dc: 7 },
        success: { text: "You kill the first one and the rest melt into the dark.", hunger: -20, exposure: 0.6 },
        fail: { text: "They swarm you. You escape torn and bleeding.", hp: -22, exposure: 0.6, cause: "mutts" },
      },
      {
        id: "climb", label: "Climb out of reach", hint: "Speed check", tag: "balanced",
        check: { stat: "speed", dc: 6 },
        success: { text: "You scramble up a tree and wait for them to lose interest.", exposure: 0.2 },
        fail: { text: "Teeth close on your ankle as you climb.", hp: -14, exposure: 0.3, cause: "mutts" },
      },
      {
        id: "run", label: "Run", hint: "Lose them, end up somewhere new", tag: "cautious",
        success: { text: "You run blind through the dark until the howls fade.", move: "random", hp: -5, exposure: 0.5 },
      },
    ],
  },
  {
    id: "whisper",
    phases: ["night"],
    weight: 0.8,
    title: "Whispers",
    text: "You hear voices nearby: two tributes, arguing in whispers about which of them keeps watch.",
    choices: [
      {
        id: "strike", label: "Strike while they argue", hint: "Hunt", tag: "aggressive",
        success: { text: "You creep closer, picking the weaker voice.", seek: 1, exposure: 0.5 },
      },
      {
        id: "listen", label: "Listen and learn their plans", hint: "Speed check", tag: "balanced",
        check: { stat: "speed", dc: 5 },
        success: { text: "They mention a supply cache. You get there first.", gain: "supply", exposure: 0.3 },
        fail: { text: "A twig snaps under your foot. The whispering stops.", exposure: 0.85 },
      },
      {
        id: "leave", label: "Back away", hint: "Safe", tag: "cautious",
        success: { text: "Two against one is bad odds. You leave.", move: "random", exposure: 0.25 },
      },
    ],
  },
  {
    id: "anthem",
    phases: ["night"],
    weight: 1,
    title: "The Anthem",
    text: "The anthem blares and the sky lights up with faces. You count them. Then you count again. Fewer of you every night.",
    choices: [
      {
        id: "plan", label: "Plan tomorrow's hunt", hint: "More dangerous tomorrow", tag: "aggressive",
        success: { text: "You memorize which districts are left and plan your route.", seek: 0.6, exposure: 0.5, hp: 4 },
      },
      {
        id: "sleep", label: "Sleep while you can", hint: "Heal", tag: "cautious",
        success: { text: "You curl up and sleep like the dead.", hp: 12, exposure: 0.35 },
      },
      {
        id: "forage", label: "Forage by moonlight", hint: "Survival check", tag: "balanced",
        check: { stat: "survival", dc: 6, skill: "traps" },
        success: { text: "Roots, nuts, a bird's nest. A real meal.", hunger: -35, exposure: 0.4 },
        fail: { text: "You find nothing but thorns.", hp: -4, exposure: 0.4 },
      },
    ],
  },
];

export const SCENE_BY_ID = new Map(SCENES.map((s) => [s.id, s]));
