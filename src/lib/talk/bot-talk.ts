// What computer tributes say when you talk to them. Each personality has its
// own voice, and some of them lie: a schemer might point you the wrong way.

import { createRng, type Rng } from "@/lib/engine/rng";
import { hashString } from "@/lib/explore/world";
import { ITEMS, SKILLS, ZONES, fightingWeapon, type Tribute, type Zone } from "@/lib/game";

export type TalkTopic = "hello" | "training" | "seen" | "gear" | "ally" | "threat" | "plan" | "bye";
export type TalkPlace = "training" | "arena";

export const TOPICS: Record<TalkTopic, { label: string; places: TalkPlace[] }> = {
  hello: { label: "👋 Who are you?", places: ["training", "arena"] },
  training: { label: "🏋️ What have you been training?", places: ["training"] },
  seen: { label: "👀 Seen anyone around here?", places: ["arena"] },
  gear: { label: "🎒 What are you carrying?", places: ["arena"] },
  plan: { label: "🧭 What's the plan?", places: ["training", "arena"] },
  ally: { label: "🤝 Want to team up?", places: ["training", "arena"] },
  threat: { label: "😠 Stay out of my way.", places: ["training", "arena"] },
  bye: { label: "👋 See you around.", places: ["training", "arena"] },
};

export type BotLine = { text: string; attack?: boolean };

type Ctx = {
  bot: Tribute;
  me: Tribute;
  tributes: Tribute[];
  place: TalkPlace;
  turn: number; // how many times you've talked this conversation, so repeats vary
};

const pick = (rng: Rng, lines: string[]) => rng.pick(lines);
const skillName = (t: Tribute) => SKILLS.find((s) => s.id === t.skill)?.name.toLowerCase() ?? "fighting";
const zoneName = (z: Zone | null) => ZONES[(z ?? "cornucopia") as Zone].name;

export function botReply(topic: TalkTopic, c: Ctx): BotLine {
  const { bot, me, place } = c;
  const rng = createRng(hashString(`${bot.id}:${me.id}:${topic}:${c.turn}`));
  const kind = bot.personality ?? "survivor";
  const allies = me.ally_id === bot.id;
  const sameDistrict = me.district === bot.district;
  const lies = kind === "schemer" && rng.chance(0.4);

  switch (topic) {
    case "hello": {
      if (allies) return { text: pick(rng, [`It's me, ${bot.name}. Your ally, remember? Keep your voice down.`, `Still here. Still on your side.`]) };
      const intro = {
        hunter: [`${bot.name}, District ${bot.district}. Remember it. It's the last name you'll hear.`, `I'm ${bot.name}. The one you should be scared of.`],
        survivor: [`I'm ${bot.name}, District ${bot.district}. I'm not looking for trouble.`, `${bot.name}. Please, I just want to get home.`],
        schemer: [`${bot.name}, District ${bot.district}. Friends are worth more than knives in here. Usually.`, `Call me ${bot.name}. I think you and I could be useful to each other.`],
      }[kind];
      const extra = sameDistrict ? " We're from the same district. That has to count for something." : "";
      return { text: pick(rng, intro) + extra };
    }
    case "training": {
      const truth = `${skillName(bot)}`;
      const fake = pick(rng, SKILLS.filter((s) => s.id !== bot.skill).map((s) => s.name.toLowerCase()));
      const said = lies ? fake : truth;
      const lines = {
        hunter: [`${cap(said)}. Come by the station and watch. I don't miss.`, `${cap(said)}. And lifting. You'll see why.`],
        survivor: [`A bit of everything. Mostly ${said}. And which plants won't kill me.`, `${cap(said)}, I guess. I'm not very good yet.`],
        schemer: [`Oh, ${said}. Nothing special.`, `${cap(said)}. Why, worried?`],
      }[kind];
      return { text: pick(rng, lines) };
    }
    case "seen": {
      const others = c.tributes.filter((t) => t.alive && t.id !== bot.id && t.id !== me.id);
      if (!others.length) return { text: "No one. It's just us now." };
      const t = rng.pick(others);
      const zones: Zone[] = ["forest", "river", "cliffs", "meadow", "swamp", "cornucopia"];
      const where = lies ? zoneName(rng.pick(zones.filter((z) => z !== t.location))) : zoneName(t.location);
      if (kind === "hunter" && !allies) return { text: pick(rng, [`Why would I tell you? Find your own prey.`, `Plenty of people. Fewer every day.`]) };
      return { text: pick(rng, [`I saw ${t.name} from District ${t.district} heading for ${where}.`, `${t.name} was at ${where} not long ago. Watch yourself.`]) };
    }
    case "gear": {
      const w = fightingWeapon(bot);
      const real = w === "fists" ? "nothing but my hands" : ITEMS[w].name.toLowerCase();
      if (kind === "hunter") return { text: w === "fists" ? `I don't need a weapon for you.` : `${cap(real)}. Want a closer look?` };
      if (kind === "survivor") return { text: allies ? `Just ${real}. And a little food.` : `Not much. Nothing worth taking, honestly.` };
      return { text: lies ? `A spear. Two, actually.` : `${cap(real)}. Don't tell anyone.` };
    }
    case "plan": {
      if (place === "training") {
        return {
          text: {
            hunter: pick(rng, [`Run for the Cornucopia when the gong goes. Take everything.`, `Win. What else is there?`]),
            survivor: pick(rng, [`Grab one bag and run for the trees.`, `Stay away from the horn. Find water first.`]),
            schemer: pick(rng, [`Let the big ones kill each other. Be there at the end.`, `Make friends. Then see who's left.`]),
          }[kind],
        };
      }
      return {
        text: {
          hunter: pick(rng, [`Hunting. Same as always.`, `Find the next one. Finish it.`]),
          survivor: pick(rng, [`Keep moving. Keep fed. Stay out of the fire.`, `Wait it out somewhere quiet.`]),
          schemer: pick(rng, [`Watch. Listen. Strike when they're tired.`, `There's a feast coming, I can feel it. Be ready.`]),
        }[kind],
      };
    }
    case "threat": {
      if (place === "training") {
        return { text: pick(rng, kind === "hunter" ? [`Say that in the arena.`, `Peacekeepers are watching. Lucky you.`] : [`Save it for the arena.`, `Easy. We're not in there yet.`]) };
      }
      if (allies) return { text: `Are you threatening me? I thought we were in this together.` };
      if (kind === "hunter") return { text: pick(rng, [`Is that a challenge? Fine.`, `Wrong thing to say.`]), attack: true };
      if (kind === "schemer") return { text: pick(rng, [`Bold. We'll see who's standing tomorrow.`, `Noted. I never forget a face.`]) };
      return { text: pick(rng, [`Okay, okay! I'm going.`, `I don't want to fight you.`]) };
    }
    case "bye":
      return { text: pick(rng, allies ? [`Stay alive.`, `I'll find you later.`] : [`Watch your back.`, `Maybe.`, `Good luck. You'll need it.`]) };
    case "ally":
      return { text: "" }; // decided by the server, see allyReply
  }
}

export function allyReply(bot: Tribute, outcome: "allied" | "declined" | "taken", already: boolean): string {
  const rng = createRng(hashString(`${bot.id}:ally:${outcome}`));
  if (already) return "We already are. Don't make me regret it.";
  if (outcome === "taken") return pick(rng, ["I already have someone watching my back.", "One of us is already spoken for."]);
  if (outcome === "allied") {
    return {
      hunter: pick(rng, ["Fine. Keep up, and don't get in my way.", "You'd be useful. For now."]),
      survivor: pick(rng, ["Yes. Please. I can't do this alone.", "Okay. Together, then."]),
      schemer: pick(rng, ["I was hoping you'd ask. Partners.", "Deal. Watch my back, I'll watch yours."]),
    }[bot.personality ?? "survivor"];
  }
  return {
    hunter: pick(rng, ["An ally? I'd only have to kill you later.", "I don't team up with prey."]),
    survivor: pick(rng, ["I'm sorry. I can't trust anyone.", "I'd rather go it alone."]),
    schemer: pick(rng, ["Not yet. Prove you're worth it.", "Ask me again when I know you better."]),
  }[bot.personality ?? "survivor"];
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
