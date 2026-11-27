"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useGameRoom, type Room } from "./use-game-room";
import Lobby from "./lobby";
import Reaping from "./reaping";
import Training from "./training";
import Arena from "./arena";
import Victory from "./victory";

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
      return <Training room={ready} />;
    case "arena":
      return <Arena room={ready} />;
    case "finished":
      return <Victory room={ready} />;
  }
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-black text-white flex flex-col items-center justify-center gap-4 px-4 text-center">
      {children}
    </main>
  );
}
