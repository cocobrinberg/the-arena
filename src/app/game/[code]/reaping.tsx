"use client";

import { useEffect, useRef, useState } from "react";
import { finishReaping, volunteer } from "@/lib/server/actions";
import { sfx } from "@/lib/sfx";
import type { ReapingSlot, Tribute } from "@/lib/game";
import { Avatar, Button, districtColor, useAction } from "@/components/ui";
import { ThreeCanvas } from "@/components/three-canvas";
import { Reaping3D } from "@/components/reaping/reaping-3d";
import type { ReadyRoom } from "./room";

export default function Reaping({ room }: { room: ReadyRoom }) {
  const { game, tributes, entries, userId, serverOffset } = room;
  const [now, setNow] = useState(() => Date.now());
  const { busy, error, run } = useAction();
  const isHost = game.host_id === userId;

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, []);

  const schedule = game.reaping?.schedule ?? [];
  const started = game.reaping_started_at ? Date.parse(game.reaping_started_at) : null;
  const elapsed = started === null ? -1 : now + serverOffset - started;
  const total = game.reaping?.total ?? 0;
  const done = started !== null && elapsed >= total;
  const current = schedule.find((s) => elapsed >= s.start && elapsed < s.end) ?? null;
  const byId = new Map(tributes.map((t) => [t.id, t]));

  const revealed = (slot: ReapingSlot) => {
    if (elapsed >= slot.end) return slot.tributeIds.length;
    if (elapsed < slot.start + slot.reveal) return 0;
    return Math.min(slot.tributeIds.length, Math.floor((elapsed - slot.start - slot.reveal) / slot.perName) + 1);
  };

  // A drumbeat as each name is read.
  const lastReveal = useRef("");
  const shown = current ? `${current.district}:${revealed(current)}` : "";
  useEffect(() => {
    if (shown && shown !== lastReveal.current && !shown.endsWith(":0")) sfx.drum();
    lastReveal.current = shown;
  }, [shown]);

  const myEntry = entries.find((e) => e.user_id === userId);
  const iAmTribute = tributes.some((t) => t.user_id === userId);
  const namesDoneAt = current ? current.start + current.reveal + current.perName * current.tributeIds.length : 0;
  const volunteerOpen =
    !!current?.volunteerUntil && elapsed >= namesDoneAt - current.perName && elapsed <= current.volunteerUntil;
  const canVolunteer = volunteerOpen && myEntry?.district === current?.district && !iAmTribute;

  return (
    <main className="min-h-screen bg-gradient-to-b from-zinc-950 via-black to-black text-white px-4 py-6">
      <div className="max-w-5xl mx-auto flex flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-gray-500">Game {game.code}</p>
            <h1 className="text-3xl sm:text-4xl font-black text-gilded">The Reaping</h1>
          </div>
          {isHost && (
            <Button variant={done ? "primary" : "ghost"} disabled={busy} onClick={() => run(() => finishReaping(game.id))}>
              {done ? "Continue to Training →" : "Skip ceremony"}
            </Button>
          )}
        </header>
        {error && <p className="text-red-400 text-sm">{error}</p>}

        {/* The square, live */}
        <section className="relative rounded-2xl border border-zinc-800 bg-black overflow-hidden aspect-[16/9] max-h-[62vh] w-full">
          <ThreeCanvas
            make={(cv) => new Reaping3D(cv, tributes)}
            frame={(s) =>
              s.render({
                elapsed,
                slot: done ? null : current,
                revealed: current ? revealed(current) : 0,
                volunteerOpen,
                done,
                tributes,
              })
            }
          />
          <div className="absolute left-3 top-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest">
            <span className="bg-red-600 text-white px-1.5 py-0.5 rounded animate-pulse">● Live</span>
            <span className="text-white/80 drop-shadow">Capitol broadcast</span>
          </div>
          <p className="absolute inset-x-0 bottom-0 px-4 py-3 bg-gradient-to-t from-black/90 to-transparent text-center text-sm sm:text-base text-gray-100 italic">
            {caption(elapsed, schedule[0]?.start ?? 4000, current, current ? revealed(current) : 0, volunteerOpen, done, byId)}
          </p>
        </section>

        <section className="relative rounded-2xl border border-zinc-800 bg-zinc-950 overflow-hidden min-h-40 flex flex-col items-center justify-center text-center p-6">
          <div
            className="absolute inset-0 opacity-20 transition-colors duration-700"
            style={{ background: current ? `radial-gradient(circle at 50% 0%, ${districtColor(current.district)}, transparent 70%)` : undefined }}
          />
          {started === null || elapsed < (schedule[0]?.start ?? 0) ? (
            <div className="relative">
              <p className="text-gray-400 text-lg">The square falls silent.</p>
              <p className="text-2xl sm:text-3xl font-bold mt-2">The escort steps up to the microphone…</p>
            </div>
          ) : done ? (
            <div className="relative">
              <p className="text-2xl sm:text-3xl font-bold">
                {tributes.length} tributes have been chosen.
              </p>
              <p className="text-gray-400 mt-2">
                {isHost ? "Continue to training when everyone's ready." : "Waiting for the host to begin training…"}
              </p>
            </div>
          ) : current ? (
            <div className="relative flex flex-col items-center gap-5 w-full">
              <p className="text-5xl sm:text-6xl font-black" style={{ color: districtColor(current.district) }}>
                District {current.district}
              </p>
              {revealed(current) === 0 ? (
                <p className="text-xl text-gray-300 animate-pulse">The escort reaches into the bowl…</p>
              ) : (
                <div className="flex flex-wrap justify-center gap-4">
                  {current.tributeIds.slice(0, revealed(current)).map((id) => {
                    const t = byId.get(id);
                    return t ? <NameCard key={id} t={t} me={t.user_id === userId} /> : null;
                  })}
                </div>
              )}

              {volunteerOpen && current.volunteerUntil && (
                <div className="w-full max-w-md flex flex-col items-center gap-3">
                  <p className="text-amber-300 font-semibold">Does anyone wish to volunteer?</p>
                  <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500"
                      style={{ width: `${Math.max(0, ((current.volunteerUntil - elapsed) / 9000) * 100)}%` }}
                    />
                  </div>
                  {canVolunteer &&
                    current.tributeIds
                      .map((id) => byId.get(id))
                      .filter((t): t is Tribute => !!t && !t.is_bot && !t.volunteered)
                      .map((t) => (
                        <Button key={t.id} disabled={busy} onClick={() => run(() => volunteer(game.id, t.id))} className="text-lg">
                          I volunteer in place of {t.name}!
                        </Button>
                      ))}
                </div>
              )}
            </div>
          ) : null}
        </section>

        {/* Roster so far */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {schedule.map((slot) => {
            const n = revealed(slot);
            const isCurrent = current?.district === slot.district;
            return (
              <div
                key={slot.district}
                className="rounded-xl border p-3 bg-zinc-950 transition"
                style={{ borderColor: isCurrent ? districtColor(slot.district) : "#27272a" }}
              >
                <div className="text-sm font-bold mb-2" style={{ color: districtColor(slot.district) }}>
                  District {slot.district}
                </div>
                <ul className="space-y-1.5">
                  {slot.tributeIds.map((id, i) => {
                    const t = byId.get(id);
                    if (!t || i >= n) return <li key={id} className="text-gray-700 text-sm">? ? ?</li>;
                    return (
                      <li key={id} className={`text-sm flex items-center gap-1.5 ${t.user_id === userId ? "text-amber-400 font-semibold" : "text-gray-200"}`}>
                        <span>{t.is_bot ? "🤖" : "🧑"}</span>
                        <span className="truncate">{t.name}</span>
                        {t.volunteered && <span className="text-[10px] bg-amber-700 text-white rounded px-1">VOL</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </section>
      </div>
    </main>
  );
}

// What the broadcast's caption says at each beat of the ceremony.
function caption(
  elapsed: number, firstStart: number, slot: ReapingSlot | null, shown: number,
  volunteerOpen: boolean, done: boolean, byId: Map<string, Tribute>,
) {
  if (elapsed < 0) return "The square fills. Everyone of age stands in the roped pens, grouped by age, facing the Justice Building.";
  if (done) return "The tributes stand together on the stage. They shake hands, the anthem plays, and Peacekeepers lead them into the Justice Building.";
  if (!slot || elapsed < firstStart) {
    const k = elapsed / Math.max(1, firstStart);
    if (k < 0.4) return "The mayor reads the history of the Games: the uprising, the defeat, the treaty that demands tribute every year.";
    if (k < 0.75) return "A Capitol film plays on the big screens. Nobody in the crowd moves.";
    return "The escort beams at the crowd and taps the microphone. “What a day! Shall we begin?”";
  }
  if (volunteerOpen) return "“Do we have any volunteers?” The square holds its breath.";
  if (shown === 0) return `District ${slot.district}. The escort crosses to the glass bowl, reaches in, and draws a single slip of paper…`;
  const last = byId.get(slot.tributeIds[shown - 1]);
  if (!last) return "";
  if (last.volunteered) return `“I volunteer!” ${last.name} pushes through the crowd to take ${last.drawn_name ?? "their"}'s place.`;
  return `“${last.name}!” The crowd parts. ${last.name} walks up the aisle and climbs the steps to the stage.`;
}

function NameCard({ t, me }: { t: Tribute; me: boolean }) {
  return (
    <div className="animate-[reveal_0.6s_ease-out] flex flex-col items-center gap-2 bg-black/60 border border-zinc-700 rounded-xl px-6 py-4 min-w-44">
      <Avatar t={t} size={56} />
      <p className={`text-2xl font-bold ${me ? "text-amber-400" : ""}`}>{t.name}</p>
      {t.volunteered ? (
        <p className="text-xs text-amber-400 font-semibold uppercase tracking-wider">
          Volunteer · in place of {t.drawn_name}
        </p>
      ) : (
        <p className="text-xs text-gray-500 uppercase tracking-wider">{t.is_bot ? "Computer tribute" : me ? "That's you!" : "Player"}</p>
      )}
    </div>
  );
}
