export default function Home() {
  return (
    <main className="min-h-screen bg-black text-white flex flex-col items-center justify-center gap-6">
      <h1 className="text-6xl font-bold tracking-widest text-amber-500">THE ARENA</h1>
      <p className="text-gray-400 italic">May the odds be ever in your favor.</p>
      <div className="flex gap-4">
        <button className="px-6 py-3 bg-amber-600 hover:bg-amber-500 rounded font-semibold">
          Create Game
        </button>
        <button className="px-6 py-3 border border-amber-600 hover:bg-amber-600/20 rounded font-semibold">
          Join Game
        </button>
      </div>
    </main>
  );
}