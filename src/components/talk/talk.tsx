"use client";

// Talking to other tributes. Computer tributes answer from a script that
// fits their personality; real players chat live over a realtime channel
// (nothing is stored). Alliances made here are real: they go through the
// server like any other move.

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { formAlliance } from "@/lib/server/actions";
import { TOPICS, allyReply, botReply, type TalkPlace, type TalkTopic } from "@/lib/talk/bot-talk";
import type { Tribute } from "@/lib/game";
import { Avatar } from "@/components/ui";
import { sfx } from "@/lib/sfx";

export type Line = { id: string; who: "me" | "them" | "note"; text: string; offer?: boolean };
type Wire = { from: string; to: string; text: string; kind: "say" | "ally" | "ally-yes" };

export type Talk = {
  threads: Record<string, Line[]>;
  unread: { from: string; text: string } | null;
  clearUnread: () => void;
  add: (peer: string, line: Omit<Line, "id">) => void;
  send: (peer: string, text: string, kind?: Wire["kind"]) => void;
};

let lineId = 0;
const newId = () => `l${++lineId}`;

// One per page: keeps every conversation, and listens for players talking to you.
export function useTalk(gameId: string, meId: string | null): Talk {
  const [threads, setThreads] = useState<Record<string, Line[]>>({});
  const [unread, setUnread] = useState<Talk["unread"]>(null);
  const channel = useRef<RealtimeChannel | null>(null);

  const add = useCallback((peer: string, line: Omit<Line, "id">) => {
    setThreads((t) => ({ ...t, [peer]: [...(t[peer] ?? []), { ...line, id: newId() }].slice(-60) }));
  }, []);

  useEffect(() => {
    if (!meId) return;
    const supabase = createClient();
    const ch = supabase.channel(`talk:${gameId}`);
    ch.on("broadcast", { event: "msg" }, ({ payload }) => {
      const m = payload as Wire;
      if (m?.to !== meId || typeof m.text !== "string") return;
      const text = m.text.slice(0, 280);
      add(m.from, { who: m.kind === "say" ? "them" : "note", text, offer: m.kind === "ally" });
      setUnread({ from: m.from, text: m.kind === "ally" ? "wants to be allies" : text });
      sfx.chime();
    }).subscribe();
    channel.current = ch;
    return () => {
      channel.current = null;
      void supabase.removeChannel(ch);
    };
  }, [gameId, meId, add]);

  const send = useCallback((peer: string, text: string, kind: Wire["kind"] = "say") => {
    if (!meId) return;
    void channel.current?.send({ type: "broadcast", event: "msg", payload: { from: meId, to: peer, text, kind } satisfies Wire });
  }, [meId]);

  return { threads, unread, clearUnread: useCallback(() => setUnread(null), []), add, send };
}

type PanelProps = {
  gameId: string;
  me: Tribute;
  peer: Tribute;
  tributes: Tribute[];
  place: TalkPlace;
  talk: Talk;
  loneWolves: boolean;
  onClose: () => void;
  // On the map: a hunter you provoke attacks you.
  onAttack?: (id: string) => void;
  // On the map: note the offer in your map report before asking a player.
  onOffer?: (id: string) => Promise<void>;
};

export function TalkPanel({ gameId, me, peer, tributes, place, talk, loneWolves, onClose, onAttack, onOffer }: PanelProps) {
  const lines = talk.threads[peer.id] ?? [];
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const [asked, setAsked] = useState<Set<TalkTopic>>(new Set());
  const turn = useRef(lines.length);
  const scroller = useRef<HTMLDivElement>(null);
  const allies = me.ally_id === peer.id;

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [lines.length, typing]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const reply = (text: string, after?: () => void) => {
    setTyping(true);
    setTimeout(() => {
      setTyping(false);
      talk.add(peer.id, { who: "them", text });
      after?.();
    }, 500 + Math.min(900, text.length * 12));
  };

  const askAlliance = async () => {
    if (loneWolves) {
      talk.add(peer.id, { who: "note", text: "Alliances are forbidden in these Games." });
      return;
    }
    if (!peer.is_bot) await onOffer?.(peer.id);
    const res = await formAlliance(gameId, peer.id).catch(() => null);
    if (!res || !res.ok) {
      talk.add(peer.id, { who: "note", text: res && !res.ok ? res.error : "Couldn't reach the server." });
      return;
    }
    if (peer.is_bot) {
      const outcome = res.outcome === "allied" ? "allied" : res.outcome === "taken" ? "taken" : "declined";
      reply(allyReply(peer, outcome, allies), () => {
        if (outcome === "allied" && !allies) talk.add(peer.id, { who: "note", text: `🤝 You and ${peer.name} are allies now.` });
      });
      return;
    }
    if (res.outcome === "allied") {
      talk.send(peer.id, `🤝 ${me.name} accepted. You're allies now.`, "ally-yes");
      talk.add(peer.id, { who: "note", text: `🤝 You and ${peer.name} are allies now.` });
    } else if (res.outcome === "taken") {
      talk.add(peer.id, { who: "note", text: "One of you already has an ally." });
    } else {
      talk.send(peer.id, `🤝 ${me.name} wants to be allies.`, "ally");
      talk.add(peer.id, { who: "note", text: `You offered ${peer.name} an alliance. They have to accept.` });
    }
  };

  const ask = (topic: TalkTopic) => {
    if (typing) return;
    const label = TOPICS[topic].label.replace(/^\S+\s/, "");
    talk.add(peer.id, { who: "me", text: label });
    setAsked((s) => new Set(s).add(topic));
    if (!peer.is_bot) {
      if (topic === "ally") void askAlliance();
      else talk.send(peer.id, label);
      if (topic === "bye") onClose();
      return;
    }
    if (topic === "ally") {
      void askAlliance();
      return;
    }
    const line = botReply(topic, { bot: peer, me, tributes, place, turn: turn.current++ });
    reply(line.text, () => {
      if (line.attack && onAttack) setTimeout(() => onAttack(peer.id), 700);
      if (topic === "bye") setTimeout(onClose, 700);
    });
  };

  const sendDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim().slice(0, 280);
    if (!text) return;
    talk.add(peer.id, { who: "me", text });
    talk.send(peer.id, text);
    setDraft("");
  };

  const topics = (Object.keys(TOPICS) as TalkTopic[]).filter(
    (k) => TOPICS[k].places.includes(place) && !(k === "ally" && (allies || loneWolves)) && !(peer.is_bot && asked.has(k) && k === "hello"),
  );

  return (
    <div className="fixed inset-x-0 bottom-0 sm:inset-auto sm:right-4 sm:bottom-4 z-[60] sm:w-[24rem] p-2 pointer-events-none">
      <div className="pointer-events-auto bg-zinc-950/95 border-2 border-zinc-700 rounded-2xl shadow-2xl flex flex-col max-h-[70vh] animate-[fade-up_0.25s_ease-out]">
        <div className="flex items-center gap-3 p-3 border-b border-zinc-800">
          <Avatar t={peer} size={40} />
          <div className="min-w-0 flex-1">
            <div className="font-bold truncate">{peer.name}{allies && " 🤝"}</div>
            <div className="text-xs text-gray-400">
              District {peer.district} · {peer.is_bot ? "computer tribute" : "real player"}
            </div>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-zinc-800 hover:bg-zinc-700 font-bold" aria-label="Stop talking">✕</button>
        </div>

        <div ref={scroller} className="flex-1 overflow-y-auto p-3 flex flex-col gap-2 min-h-32">
          {lines.length === 0 && (
            <p className="text-sm text-gray-500 italic">
              {peer.is_bot ? `${peer.name} eyes you warily.` : `Say something to ${peer.name}. Only they can hear you.`}
            </p>
          )}
          {lines.map((l) =>
            l.who === "note" ? (
              <div key={l.id} className="text-xs text-center text-emerald-300 flex flex-col items-center gap-1">
                <span>{l.text}</span>
                {l.offer && !allies && (
                  <button onClick={() => void askAlliance()} className="px-3 py-1 rounded-full bg-emerald-700 hover:bg-emerald-600 text-white font-bold">
                    Accept alliance
                  </button>
                )}
              </div>
            ) : (
              <div
                key={l.id}
                className={`max-w-[85%] px-3 py-2 rounded-2xl text-sm ${
                  l.who === "me" ? "self-end bg-amber-700 text-white rounded-br-sm" : "self-start bg-zinc-800 text-gray-100 rounded-bl-sm"
                }`}
              >
                {l.text}
              </div>
            ),
          )}
          {typing && <div className="self-start bg-zinc-800 text-gray-400 px-3 py-2 rounded-2xl text-sm animate-pulse">…</div>}
        </div>

        <div className="p-2 border-t border-zinc-800 flex flex-wrap gap-1.5">
          {topics.map((k) => (
            <button
              key={k}
              disabled={typing}
              onClick={() => ask(k)}
              className="px-2.5 py-1.5 rounded-full text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50"
            >
              {TOPICS[k].label}
            </button>
          ))}
        </div>
        {!peer.is_bot && (
          <form onSubmit={sendDraft} className="p-2 pt-0 flex gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={280}
              placeholder={`Message ${peer.name}…`}
              className="flex-1 min-w-0 px-3 py-2 bg-black border border-zinc-700 rounded-lg text-sm focus:outline-none focus:border-amber-500"
            />
            <button type="submit" className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 font-bold text-sm">Send</button>
          </form>
        )}
      </div>
    </div>
  );
}

// A little "someone is talking to you" chip.
export function IncomingTalk({ talk, tributes, onOpen }: { talk: Talk; tributes: Tribute[]; onOpen: (id: string) => void }) {
  const u = talk.unread;
  const from = u ? tributes.find((t) => t.id === u.from) : null;
  if (!u || !from) return null;
  return (
    <button
      onClick={() => {
        talk.clearUnread();
        onOpen(from.id);
      }}
      className="fixed left-1/2 -translate-x-1/2 top-3 z-[55] max-w-[90vw] flex items-center gap-2 px-3 py-2 rounded-full bg-zinc-900/95 border-2 border-amber-500 shadow-xl animate-[fade-up_0.25s_ease-out]"
    >
      <Avatar t={from} size={26} />
      <span className="text-sm truncate"><b>{from.name}</b>: {u.text}</span>
      <span className="text-xs text-amber-400 font-bold shrink-0">Reply</span>
    </button>
  );
}
