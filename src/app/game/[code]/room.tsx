"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useGameRoom, type Room } from "./use-game-room";
import Lobby from "./lobby";
import Reaping from "./reaping";
import Training from "./training";
import Arena from "./arena";
import Victory from "./victory";

const ChariotRace = dynamic(() => import("@/components/parade/chariot-race"), { ssr: false });

export type ReadyRoom = Room & { game: NonNullable<Room["game"]>; userId: string };

export default function GameRoom() {
  const params = useParams<{ code: string }>();
  const code = params.code.toUpperCase();
  const room = useGameRoom(code);

  if (room.status === "loading") return <Screen><p className="text-gray-400 animate-pulse">Loading…</p></Screen>;
  if (room.status === "missing") {
    return (
      <Screen>
        <p className="text-xl">No game found with code <b className="text-amber-500">{code}</b>.</p>
        <Link href="/" className="text-amber-500 underline">Back to the start</Link>
      </Screen>
    );
  }
  if (room.status === "error" || !room.game || !room.userId) {
    return (
      <Screen>
        <p className="text-red-400">{room.error ?? "Something went wrong."}</p>
        <Link href="/" className="text-amber-500 underline">Back to the start</Link>
      </Screen>
    );
  }

  const ready = room as ReadyRoom;
  switch (room.game.status) {
    case "lobby":
      return <Lobby room={ready} />;
    case "reaping":
      return <Reaping room={ready} />;
    case "training":
      return <ParadeThenTraining room={ready} />;
    case "arena":
      return <Arena room={ready} />;
    case "finished":
      return <Victory room={ready} />;
  }
}

// Everyone watches the chariot race once before training (remembered per game).
function ParadeThenTraining({ room }: { room: ReadyRoom }) {
  const key = `arena:parade:${room.game.id}`;
  const [seen, setSeen] = useState<boolean | null>(null);
  useEffect(() => {
    let v = false;
    try {
      v = localStorage.getItem(key) === "1";
    } catch {}
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after mount
    setSeen(v);
  }, [key]);
  if (seen === null) return null;
  if (seen) return <Training room={room} />;
  const me = room.tributes.find((t) => t.user_id === room.userId);
  return (
    <ChariotRace
      seed={room.game.id}
      tributes={room.tributes}
      myDistrict={me?.district ?? null}
      onDone={() => {
        try {
          localStorage.setItem(key, "1");
        } catch {}
        setSeen(true);
      }}
    />
  );
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen text-white flex flex-col items-center justify-center gap-4 px-4 text-center">
      {children}
    </main>
  );
}
