// Lets a fight make sure your latest map progress (what you've picked up,
// what you're holding) has reached the server before it reads it.

type Flush = () => Promise<void>;
const flushers = new Set<Flush>();

export function registerFlush(f: Flush) {
  flushers.add(f);
  return () => {
    flushers.delete(f);
  };
}

export async function flushExplore(timeoutMs = 2500) {
  const all = Promise.all([...flushers].map((f) => f().catch(() => {})));
  await Promise.race([all, new Promise((r) => setTimeout(r, timeoutMs))]);
}
