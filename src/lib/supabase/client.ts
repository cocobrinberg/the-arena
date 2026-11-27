import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | undefined;

// Supabase client for code that runs in the browser (Client Components).
// One shared instance, so realtime connections and login state are reused.
export function createClient() {
  client ??= createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    // Live fights send ~15-20 messages a second.
    { realtime: { params: { eventsPerSecond: 40 } } },
  );
  return client;
}

// Makes sure the player has a (guest) account, creating one if needed.
// Returns the player's user id.
export async function ensureSignedIn(): Promise<string> {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  if (data.session) return data.session.user.id;

  const { data: signIn, error } = await supabase.auth.signInAnonymously();
  if (error || !signIn.user) throw error ?? new Error("Could not sign in");
  return signIn.user.id;
}
