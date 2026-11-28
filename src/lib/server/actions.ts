"use server";

// The game server. Every change to the arena goes through these functions,
// which check who is asking and run the engine; players' browsers can only
// read the game state, never write it.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  advancePhase, applyFightResult, finishIfOver, liveSkirmishes, planReaping, resolvePhase,
  simulateTributeFight, startArena, type EngineEvent,
} from "@/lib/engine/engine";
import { createRng, randomSeed } from "@/lib/engine/rng";
import { hashString, liveInventory, parseReport, zoneAt } from "@/lib/explore/world";
import type { FightResult } from "@/lib/fight/sim";
import {
  FIGHT_TIMEOUT_MS, phaseEndsAt,
  type Fight, type Game, type GameEntry, type ItemId, type ReapingSlot, type Skill, type Tribute, type Zone,
} from "@/lib/game";

export type ActionResult = { ok: true } | { ok: false; error: string };

class GameError extends Error {}

async function run(fn: () => Promise<void>): Promise<ActionResult> {
  try {
    await fn();
    return { ok: true };
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong on the server." };
  }
}

async function currentUserId() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new GameError("You're not signed in. Refresh the page.");
  return data.user.id;
}

async function getGame(db: SupabaseClient, gameId: string): Promise<Game> {
  const { data, error } = await db.from("games").select("*").eq("id", gameId).single();
  if (error || !data) throw new GameError("Game not found.");
  return data as Game;
}

async function getTributes(db: SupabaseClient, gameId: string): Promise<Tribute[]> {
  const { data, error } = await db.from("tributes").select("*").eq("game_id", gameId).order("reap_order");
  if (error) throw error;
  return (data ?? []) as Tribute[];
}

async function saveTributes(db: SupabaseClient, tributes: Tribute[], only?: Iterable<string>) {
  const ids = only ? new Set(only) : null;
  const rows = ids ? tributes.filter((t) => ids.has(t.id)) : tributes;
  if (!rows.length) return;
  const { error } = await db.from("tributes").upsert(rows);
  if (error) throw error;
}

async function addEvents(db: SupabaseClient, gameId: string, day: number, phase: string, events: EngineEvent[]) {
  if (!events.length) return;
  const { error } = await db
    .from("events")
    .insert(events.map((e) => ({ game_id: gameId, day, phase, ...e })));
  if (error) throw error;
}

async function updateGame(db: SupabaseClient, gameId: string, patch: Partial<Game>) {
  const { error } = await db.from("games").update(patch).eq("id", gameId);
  if (error) throw error;
}

function requireHost(game: Game, userId: string) {
  if (game.host_id !== userId) throw new GameError("Only the host can do that.");
}

async function finishGameIfOver(db: SupabaseClient, game: Game, tributes: Tribute[]) {
  const over = finishIfOver(game, tributes);
  if (!over) return false;
  await saveTributes(db, tributes, [over.game.winner_tribute_id!]);
  await addEvents(db, game.id, game.day, game.phase, over.events);
  await updateGame(db, game.id, over.game);
  return true;
}

// --------------------------------------------------------------------- time

export async function getServerTime() {
  return Date.now();
}

// ------------------------------------------------------------------ reaping

export async function beginReaping(gameId: string) {
  return run(async () => {
    const uid = await currentUserId();
    const db = createAdminClient();
    const game = await getGame(db, gameId);
    requireHost(game, uid);

    // Lock: only one reaping per game.
    const { data: locked } = await db
      .from("games").update({ status: "reaping" }).eq("id", gameId).eq("status", "lobby").select("id");
    if (!locked?.length) throw new GameError("The reaping has already begun.");

    try {
      const { data: entries } = await db.from("game_entries").select("*").eq("game_id", gameId);
      const plan = planReaping(game, (entries ?? []) as GameEntry[], createRng(randomSeed()));
      const { data: inserted, error } = await db
        .from("tributes")
        .insert(plan.tributes.map((t) => ({ ...t, game_id: gameId })))
        .select("id, reap_order");
      if (error) throw error;
      const idByOrder = new Map(inserted!.map((r) => [r.reap_order as number, r.id as string]));
      // Record which district each player was sent to.
      await Promise.all(plan.entries.map((e) =>
        db.from("game_entries").update({ district: e.district }).eq("game_id", gameId).eq("user_id", e.user_id)));

      const schedule: ReapingSlot[] = plan.schedule.map((slot) => ({
        ...slot,
        tributeIds: plan.slotsByDistrict.get(slot.district)!.map((i) => idByOrder.get(i)!),
      }));
      await updateGame(db, gameId, {
        phase: "reaping",
        reaping: { schedule, total: plan.total },
        reaping_started_at: new Date().toISOString(),
      });
      await addEvents(db, gameId, 0, "reaping", [
        { kind: "reaping", text: "The reaping has begun. May the odds be ever in your favor.", tribute_ids: [] },
      ]);
    } catch (e) {
      await db.from("tributes").delete().eq("game_id", gameId);
      await updateGame(db, gameId, { status: "lobby" });
      throw e;
    }
  });
}

export async function volunteer(gameId: string, tributeId: string) {
  return run(async () => {
    const uid = await currentUserId();
    const db = createAdminClient();
    const game = await getGame(db, gameId);
    if (game.status !== "reaping" || !game.reaping || !game.reaping_started_at) {
      throw new GameError("It's too late to volunteer.");
    }
    const { data: entry } = await db
      .from("game_entries").select("*").eq("game_id", gameId).eq("user_id", uid).maybeSingle();
    if (!entry) throw new GameError("You're not in this game.");

    const tributes = await getTributes(db, gameId);
    if (tributes.some((t) => t.user_id === uid)) throw new GameError("You're already a tribute!");
    const target = tributes.find((t) => t.id === tributeId);
    if (!target || target.district !== entry.district || target.is_bot) {
      throw new GameError("You can only volunteer for someone from your own district.");
    }
    if (target.volunteered) throw new GameError("Someone has already volunteered in their place.");

    const slot = game.reaping.schedule.find((s) => s.district === entry.district);
    const elapsed = Date.now() - new Date(game.reaping_started_at).getTime();
    if (!slot?.volunteerUntil || elapsed < slot.start + slot.reveal || elapsed > slot.volunteerUntil + 1500) {
      throw new GameError("The moment to volunteer has passed.");
    }

    const { data: updated, error } = await db
      .from("tributes")
      .update({ drawn_name: target.name, name: entry.display_name, user_id: uid, volunteered: true })
      .eq("id", tributeId)
      .eq("volunteered", false)
      .select("id");
    if (error) throw error;
    if (!updated?.length) throw new GameError("Someone else volunteered first.");
    await addEvents(db, gameId, 0, "reaping", [
      {
        kind: "reaping",
        text: `${entry.display_name} volunteered as tribute in place of ${target.name}!`,
        tribute_ids: [tributeId],
      },
    ]);
  });
}

export async function finishReaping(gameId: string) {
  return run(async () => {
    const uid = await currentUserId();
    const db = createAdminClient();
    const game = await getGame(db, gameId);
    requireHost(game, uid);
    if (game.status !== "reaping") return;
    await updateGame(db, gameId, { status: "training" });
  });
}

// ----------------------------------------------------------------- training

const SKILL_IDS: Skill[] = ["spear", "knives", "bow", "fists", "traps"];
// Base 1 in each stat, plus what you earn in training (bots get 9 in all).
const MAX_TRAINED_TOTAL = 12;

export async function saveTraining(
  gameId: string, input: { strength: number; speed: number; survival: number; skill: Skill },
) {
  return run(async () => {
    const uid = await currentUserId();
    const db = createAdminClient();
    const game = await getGame(db, gameId);
    if (game.status !== "training") throw new GameError("Training is over.");
    // Stats come from how well you did at the training stations.
    const stats = [input.strength, input.speed, input.survival];
    if (stats.some((s) => !Number.isInteger(s) || s < 1 || s > 5) || stats.reduce((a, b) => a + b, 0) > MAX_TRAINED_TOTAL) {
      throw new GameError("Those training results don't add up.");
    }
    if (!SKILL_IDS.includes(input.skill)) throw new GameError("Pick a skill.");
    const { data, error } = await db
      .from("tributes")
      .update({ strength: input.strength, speed: input.speed, survival: input.survival, skill: input.skill, trained: true })
      .eq("game_id", gameId)
      .eq("user_id", uid)
      .select("id");
    if (error) throw error;
    if (!data?.length) throw new GameError("You aren't a tribute in this game.");
  });
}

export async function beginArena(gameId: string) {
  return run(async () => {
    const uid = await currentUserId();
    const db = createAdminClient();
    const game = await getGame(db, gameId);
    requireHost(game, uid);
    if (game.status !== "training") throw new GameError("The Games have already begun.");
    const tributes = await getTributes(db, gameId);
    const next = startArena(game, tributes, randomSeed());
    await saveTributes(db, tributes);
    await updateGame(db, gameId, { ...next, reaping_started_at: new Date().toISOString() });
    await addEvents(db, gameId, 1, "bloodbath", [
      { kind: "arena", text: `${tributes.length} tributes rise into the arena. Let the Games begin!`, tribute_ids: [] },
    ]);
  });
}

// ---------------------------------------------------------------- alliances

export type AllianceOutcome = "allied" | "declined" | "pending" | "taken";

// Ask another tribute to be your ally, face to face (in training or on the
// map). A computer tribute decides on the spot; asking again this round
// gets the same answer. A player has to ask you back.
export async function formAlliance(
  gameId: string, otherId: string,
): Promise<ActionResult & { outcome?: AllianceOutcome }> {
  let outcome: AllianceOutcome = "declined";
  const res = await run(async () => {
    const uid = await currentUserId();
    const db = createAdminClient();
    const game = await getGame(db, gameId);
    if (game.status !== "training" && game.status !== "arena") throw new GameError("Not now.");
    if (game.twist === "lone_wolves") throw new GameError("Alliances are forbidden in these Games.");
    const tributes = await getTributes(db, gameId);
    const me = tributes.find((t) => t.user_id === uid && t.alive);
    const other = tributes.find((t) => t.id === otherId && t.alive);
    if (!me) throw new GameError("You don't have a living tribute.");
    if (!other || other.id === me.id) throw new GameError("They're gone.");
    if (me.ally_id === other.id) {
      outcome = "allied";
      return;
    }
    if (me.ally_id || other.ally_id) {
      outcome = "taken";
      return;
    }

    let yes: boolean;
    if (other.is_bot) {
      const rng = createRng(hashString(`ally:${game.id}:${me.id}:${other.id}:${game.day}:${game.phase}:${game.status}`));
      const base = other.personality === "hunter" ? 0.3 : other.personality === "survivor" ? 0.55 : 0.7;
      yes = rng.next() < base + (other.district === me.district ? 0.25 : 0);
    } else if (game.status === "arena") {
      // They asked first if their map report this round names you.
      const { data } = await db.from("choices").select("choice_id")
        .eq("tribute_id", other.id).eq("day", game.day).eq("phase", game.phase).maybeSingle();
      const r = data ? parseReport(data.choice_id as string) : null;
      yes = r?.ally === me.id;
      if (!yes) {
        outcome = "pending";
        return;
      }
    } else {
      // Training: offers are kept as a row for day 0.
      const { data } = await db.from("choices").select("choice_id")
        .eq("tribute_id", other.id).eq("day", 0).eq("phase", "bloodbath").maybeSingle();
      yes = data?.choice_id === me.id;
      if (!yes) {
        const { error } = await db.from("choices").upsert(
          { game_id: gameId, tribute_id: me.id, day: 0, phase: "bloodbath", scene_id: "ally-offer", choice_id: other.id },
          { onConflict: "tribute_id,day,phase" },
        );
        if (error) throw error;
        outcome = "pending";
        return;
      }
    }
    if (!yes) return;
    me.ally_id = other.id;
    other.ally_id = me.id;
    await saveTributes(db, tributes, [me.id, other.id]);
    await addEvents(db, gameId, game.day, game.status === "arena" ? game.phase : "training", [
      { kind: "alliance", text: `${me.name} (D${me.district}) and ${other.name} (D${other.district}) shook hands on an alliance.`, tribute_ids: [me.id, other.id] },
    ]);
    outcome = "allied";
  });
  return res.ok ? { ok: true, outcome } : res;
}

// -------------------------------------------------------------------- arena

export async function submitChoice(gameId: string, choiceId: string) {
  return run(async () => {
    const uid = await currentUserId();
    const db = createAdminClient();
    const game = await getGame(db, gameId);
    if (game.status !== "arena" || game.phase_state !== "choosing") {
      throw new GameError("Too late: the host already ended this round.");
    }
    const { data: tribute } = await db
      .from("tributes").select("*").eq("game_id", gameId).eq("user_id", uid).eq("alive", true).maybeSingle();
    const t = tribute as Tribute | null;
    if (!t) throw new GameError("You don't have a living tribute.");
    if (!t.scene?.choices.some((c) => c.id === choiceId)) throw new GameError("That isn't one of your choices.");

    const { error } = await db.from("choices").upsert(
      { game_id: gameId, tribute_id: t.id, day: game.day, phase: game.phase, scene_id: t.scene.id, choice_id: choiceId },
      { onConflict: "tribute_id,day,phase" },
    );
    if (error) throw error;
    await db.from("tributes").update({ has_chosen: true }).eq("id", t.id);
  });
}

// Save what a player has done on the arena map so far this phase. Sent
// every few seconds while they play; the phase settles from the latest one.
export async function submitExplore(gameId: string, day: number, phase: string, reportJson: string) {
  return run(async () => {
    const report = parseReport(reportJson);
    if (!report) throw new GameError("That map report didn't make sense.");
    const uid = await currentUserId();
    const db = createAdminClient();
    const game = await getGame(db, gameId);
    if (game.status !== "arena") throw new GameError("The Games are over.");
    if (game.day !== day || game.phase !== phase) return; // that phase already ended
    const { data: tribute } = await db
      .from("tributes").select("id").eq("game_id", gameId).eq("user_id", uid).eq("alive", true).maybeSingle();
    if (!tribute) throw new GameError("You don't have a living tribute.");

    const { error } = await db.from("choices").upsert(
      {
        game_id: gameId, tribute_id: tribute.id, day: game.day, phase: game.phase,
        scene_id: "explore", choice_id: JSON.stringify(report),
      },
      { onConflict: "tribute_id,day,phase" },
    );
    if (error) throw error;
  });
}

// Attack someone you ran into on the map: the fight starts right now.
export async function attackTribute(gameId: string, targetId: string): Promise<ActionResult & { fightId?: string }> {
  let fightId: string | undefined;
  const res = await run(async () => {
    const uid = await currentUserId();
    const db = createAdminClient();
    const game = await getGame(db, gameId);
    if (game.status !== "arena") throw new GameError("The Games are over.");
    const tributes = await getTributes(db, gameId);
    const me = tributes.find((t) => t.user_id === uid && t.alive);
    const them = tributes.find((t) => t.id === targetId && t.alive);
    if (!me) throw new GameError("You don't have a living tribute.");
    if (!them || them.id === me.id) throw new GameError("They're already gone.");
    const { data: pend } = await db.from("fights").select("a_id, b_id").eq("game_id", gameId).eq("status", "pending");
    const busy = new Set((pend ?? []).flatMap((f) => [f.a_id as string, f.b_id as string]));
    if (busy.has(me.id)) throw new GameError("You're already in a fight.");
    if (busy.has(them.id)) throw new GameError(`${them.name} is already fighting someone.`);
    const { data, error } = await db.from("fights").insert({
      game_id: gameId, day: game.day, phase: game.phase, a_id: me.id, b_id: them.id,
      a_start_hp: me.health, b_start_hp: them.health, seed: randomSeed(),
    }).select("id").single();
    if (error) throw error;
    fightId = data.id as string;
  });
  return res.ok ? { ok: true, fightId } : res;
}

type Gear = { inventory: ItemId[]; held: ItemId | null };

// What the fighters carry right now. Players' inventories in the database
// only catch up with what they picked up on the map when the round ends, so
// mid-round this reads their saved map progress instead (and what they're
// holding, which they start the fight with).
async function liveGear(db: SupabaseClient, game: Game, fight: Pick<Fight, "day" | "phase">, pair: Tribute[]) {
  const gear: Record<string, Gear> = Object.fromEntries(pair.map((t) => [t.id, { inventory: t.inventory, held: null }]));
  // Once the round has moved on, the database is up to date.
  if (game.day !== fight.day || game.phase !== fight.phase) return gear;
  const humans = pair.filter((t) => !t.is_bot);
  if (!humans.length) return gear;
  const { data: choices } = await db
    .from("choices").select("tribute_id, choice_id")
    .in("tribute_id", humans.map((t) => t.id)).eq("day", game.day).eq("phase", game.phase);
  for (const c of choices ?? []) {
    const t = humans.find((x) => x.id === c.tribute_id);
    const report = t ? parseReport((c.choice_id as string) ?? "") : null;
    if (t && report) gear[t.id] = { inventory: liveInventory(game, t, report), held: report.held ?? null };
  }
  return gear;
}

// Settle a fight nobody played out: the computer fights it with what both
// tributes are carrying right now.
async function simulateWithGear(db: SupabaseClient, game: Game, fight: Fight, a: Tribute, b: Tribute) {
  const gear = await liveGear(db, game, fight, [a, b]);
  return simulateTributeFight(
    { ...a, inventory: gear[a.id].inventory }, { ...b, inventory: gear[b.id].inventory },
    fight.seed, [gear[a.id].held, gear[b.id].held],
  );
}

// What both fighters carry as a fight opens. Both fighters' browsers (and
// anyone watching) ask, so they all set the fight up the same way.
export async function fightLoadout(fightId: string): Promise<{ ok: true; gear: Record<string, Gear> } | { ok: false; error: string }> {
  let gear: Record<string, Gear> = {};
  const res = await run(async () => {
    await currentUserId();
    const db = createAdminClient();
    const { data: fight, error } = await db.from("fights").select("*").eq("id", fightId).single();
    if (error || !fight) throw new GameError("Fight not found.");
    const f = fight as Fight;
    const game = await getGame(db, f.game_id);
    const { data: rows } = await db.from("tributes").select("*").in("id", [f.a_id, f.b_id]);
    gear = await liveGear(db, game, f, (rows ?? []) as Tribute[]);
  });
  return res.ok ? { ok: true, gear } : res;
}

// Live skirmishes happen at most this often (ms since the last fight began).
const SKIRMISH_GAP = { bloodbath: 3500, day: 30000, night: 40000, reaping: 1e12 } as const;

// Keeps the arena moving. Every browser in the arena calls this every few
// seconds; only one call at a time does anything (the phase_state lock).
// It settles abandoned fights, starts live fights, and when the clock runs
// out, settles the phase and starts the next one. force: the host skips ahead.
export async function arenaTick(gameId: string, force = false) {
  return run(async () => {
    const uid = await currentUserId();
    const db = createAdminClient();
    const before = await getGame(db, gameId);
    if (before.status !== "arena") return;
    if (force) requireHost(before, uid);
    // Unstick a lock left by a crashed call, or a game from the old round system.
    const ends = phaseEndsAt(before) ?? 0;
    if (before.phase_state === "fighting" || before.phase_state === "recap" ||
        (before.phase_state === "resolving" && Date.now() > ends + 30000)) {
      await updateGame(db, gameId, { phase_state: "choosing", reaping_started_at: new Date().toISOString() });
      return;
    }
    const { data: locked } = await db
      .from("games").update({ phase_state: "resolving" })
      .eq("id", gameId).eq("status", "arena").eq("phase_state", "choosing").select("*");
    if (!locked?.length) return; // someone else is ticking
    const game = locked[0] as Game;
    try {
      await tick(db, game, force);
    } finally {
      await db.from("games").update({ phase_state: "choosing" }).eq("id", gameId).eq("phase_state", "resolving");
    }
  });
}

async function tick(db: SupabaseClient, game: Game, force: boolean) {
  const now = Date.now();
  const { data: pend } = await db.from("fights").select("*").eq("game_id", game.id).eq("status", "pending");
  let pending = (pend ?? []) as Fight[];
  const stale = pending.filter((f) => force || now - Date.parse(f.created_at) > FIGHT_TIMEOUT_MS);
  if (stale.length) {
    const tributes = await getTributes(db, game.id);
    for (const fight of stale) {
      const a = tributes.find((t) => t.id === fight.a_id)!;
      const b = tributes.find((t) => t.id === fight.b_id)!;
      await settleFight(db, fight, await simulateWithGear(db, game, fight, a, b));
    }
    pending = pending.filter((f) => !stale.includes(f));
    if ((await getGame(db, game.id)).status !== "arena") return;
  }

  // The clock ran out: settle this phase and start the next (once fights finish).
  if (force || now >= (phaseEndsAt(game) ?? 0)) {
    if (pending.length) return;
    await endPhase(db, game);
    return;
  }

  // Live fights, spaced out by the time since the last one began.
  const started = Date.parse(game.reaping_started_at ?? "") || now;
  if (game.phase === "bloodbath" && now - started < 6000) return; // the gong
  const { data: last } = await db
    .from("fights").select("created_at").eq("game_id", game.id).order("created_at", { ascending: false }).limit(1);
  const lastAt = Math.max(last?.[0] ? Date.parse(last[0].created_at as string) : 0, game.phase === "bloodbath" ? 0 : started);
  if (now - lastAt < SKIRMISH_GAP[game.phase]) return;

  const tributes = await getTributes(db, game.id);
  const { data: choices } = await db
    .from("choices").select("tribute_id, choice_id").eq("game_id", game.id).eq("day", game.day).eq("phase", game.phase);
  const zones = new Map<string, Zone>();
  for (const c of choices ?? []) {
    const r = parseReport(c.choice_id as string);
    if (r) zones.set(c.tribute_id as string, zoneAt(r.x, r.y));
  }
  const busy = new Set(pending.flatMap((f) => [f.a_id, f.b_id]));
  const wasAlive = new Map(tributes.map((t) => [t.id, t.alive]));
  const live = liveSkirmishes(game, tributes, busy, zones, randomSeed());
  await saveTributes(db, tributes, live.changed);
  await addEvents(db, game.id, game.day, game.phase, live.events);
  // Record bot fights too (already finished), so the next tick knows when the last one was.
  const botFights = live.events.filter((e) => e.tribute_ids.length === 2 && (e.kind === "death" || e.kind === "fight"));
  const rows = [
    ...live.pendingFights.map((f) => ({ ...f, game_id: game.id, day: game.day, phase: game.phase })),
    ...botFights.map((e) => {
      const [a, b] = e.tribute_ids.map((id) => tributes.find((t) => t.id === id)!);
      return {
        game_id: game.id, day: game.day, phase: game.phase, a_id: a.id, b_id: b.id,
        a_start_hp: Math.max(1, a.health), b_start_hp: Math.max(1, b.health), seed: 1, status: "done",
        winner_id: wasAlive.get(b.id) && !b.alive ? a.id : wasAlive.get(a.id) && !a.alive ? b.id : null,
        summary: e.text, finished_at: new Date().toISOString(),
      };
    }),
  ];
  if (rows.length) {
    const { error } = await db.from("fights").insert(rows);
    if (error) throw error;
  }
  if (live.events.some((e) => e.kind === "death")) await finishGameIfOver(db, game, tributes);
}

async function endPhase(db: SupabaseClient, game: Game) {
  const tributes = await getTributes(db, game.id);
  const { data: choices } = await db
    .from("choices").select("tribute_id, choice_id")
    .eq("game_id", game.id).eq("day", game.day).eq("phase", game.phase);
  const picks = new Map((choices ?? []).map((c) => [c.tribute_id as string, c.choice_id as string]));
  const result = resolvePhase(game, tributes, picks, randomSeed());
  await addEvents(db, game.id, game.day, game.phase, result.events);
  if (result.pendingFights.length) {
    const { error } = await db.from("fights").insert(
      result.pendingFights.map((f) => ({ ...f, game_id: game.id, day: game.day, phase: game.phase })),
    );
    if (error) throw error;
  }
  await saveTributes(db, tributes);
  if (await finishGameIfOver(db, game, tributes)) return;
  const next = advancePhase({ ...game, quiet_phases: result.quietPhases }, tributes, randomSeed());
  await saveTributes(db, tributes);
  await addEvents(db, game.id, next.game.day ?? game.day, next.game.phase ?? game.phase, next.events);
  await updateGame(db, game.id, {
    ...next.game,
    quiet_phases: result.quietPhases,
    ...(next.finished ? {} : { reaping_started_at: new Date().toISOString() }),
  });
}

async function settleFight(db: SupabaseClient, fight: Fight, result: FightResult) {
  // Lock the fight so it can only be settled once.
  const { data: locked } = await db
    .from("fights").update({ status: "done", finished_at: new Date().toISOString() })
    .eq("id", fight.id).eq("status", "pending").select("id");
  if (!locked?.length) return;

  const game = await getGame(db, fight.game_id);
  const tributes = await getTributes(db, fight.game_id);
  const applied = applyFightResult(game, tributes, fight, result, createRng(fight.seed));
  for (const id of [fight.a_id, fight.b_id]) {
    const t = tributes.find((x) => x.id === id)!;
    t.last_outcome = `${(t.last_outcome ?? "").replace(/ Fight!$/, "")} ${applied.summary}`.trim();
  }
  await saveTributes(db, tributes, applied.changed);
  await addEvents(db, game.id, fight.day, fight.phase, applied.events);
  const pair = [fight.a_id, fight.b_id];
  await db.from("fights").update({
    winner_id: result.winner === null ? null : pair[result.winner],
    fled_id: result.fled === null ? null : pair[result.fled],
    a_hp: tributes.find((t) => t.id === fight.a_id)!.health,
    b_hp: tributes.find((t) => t.id === fight.b_id)!.health,
    summary: applied.summary,
  }).eq("id", fight.id);

  if (game.status === "arena") await finishGameIfOver(db, game, tributes);
}

function validResult(r: FightResult, fight: Fight): FightResult {
  const side = (v: unknown) => (v === 0 || v === 1 ? v : null);
  if (!r || !Array.isArray(r.hp) || !["ko", "fled", "time"].includes(r.reason)) {
    throw new GameError("Invalid fight result.");
  }
  const hp: [number, number] = [
    Math.max(0, Math.min(fight.a_start_hp, Math.round(Number(r.hp[0]) || 0))),
    Math.max(0, Math.min(fight.b_start_hp, Math.round(Number(r.hp[1]) || 0))),
  ];
  const winner = r.reason === "ko" ? side(r.winner) : null;
  const fled = r.reason === "fled" ? side(r.fled) : null;
  if (r.reason === "ko" && winner === null) throw new GameError("Invalid fight result.");
  if (winner !== null) hp[1 - winner] = 0;
  return { reason: r.reason, winner, fled, hp };
}

export async function reportFight(fightId: string, result: FightResult) {
  return run(async () => {
    const uid = await currentUserId();
    const db = createAdminClient();
    const { data } = await db.from("fights").select("*").eq("id", fightId).single();
    const fight = data as Fight | null;
    if (!fight || fight.status !== "pending") return; // already settled
    const { data: a } = await db.from("tributes").select("user_id").eq("id", fight.a_id).single();
    if (a?.user_id !== uid) throw new GameError("Only the fighter running this fight can report it.");
    await settleFight(db, fight, validResult(result, fight));
  });
}

export async function forceResolveFights(gameId: string) {
  return run(async () => {
    const uid = await currentUserId();
    const db = createAdminClient();
    const game = await getGame(db, gameId);
    requireHost(game, uid);
    const { data } = await db.from("fights").select("*").eq("game_id", gameId).eq("status", "pending");
    const tributes = await getTributes(db, gameId);
    for (const fight of (data ?? []) as Fight[]) {
      const a = tributes.find((t) => t.id === fight.a_id)!;
      const b = tributes.find((t) => t.id === fight.b_id)!;
      await settleFight(db, fight, await simulateWithGear(db, game, fight, a, b));
    }
  });
}

