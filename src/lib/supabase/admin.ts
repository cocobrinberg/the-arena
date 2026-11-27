import "server-only";
import { createClient } from "@supabase/supabase-js";

// Full-access Supabase client for the game server. Uses the SECRET key,
// which must never reach the browser (this file can't be imported there).
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_SECRET_KEY is not set. Add it to .env.local and to Vercel.");
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
