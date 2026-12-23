import { createClient } from "@supabase/supabase-js";

import { getSupabaseAnonKey, getSupabaseUrl } from "@/lib/env";
import type { Database } from "@/types/database";

/**
 * Called by the crons in vercel.json. Supabase pauses free projects after a
 * week with too few queries; a few a day is typically enough to prevent it.
 *
 * Open to anyone on purpose: it reads without a login, so row level security
 * returns no rows, and the response only says whether the database answered.
 */
export async function GET() {
  const supabase = createClient<Database>(getSupabaseUrl(), getSupabaseAnonKey(), {
    auth: { persistSession: false },
  });
  for (const table of ["texts", "vocabulary", "review_items"] as const) {
    const { error } = await supabase.from(table).select("id").limit(1);
    if (error) {
      console.error("keep-warm failed:", table, error.message);
      return Response.json({ ok: false }, { status: 500 });
    }
  }
  return Response.json({ ok: true });
}
