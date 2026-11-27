import { Suspense } from "react";
import Lobby from "./lobby";

export default function GamePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-black text-gray-400 flex items-center justify-center">
          Loading…
        </main>
      }
    >
      <Lobby />
    </Suspense>
  );
}
