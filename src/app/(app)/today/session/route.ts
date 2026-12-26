import { loadDailySession } from "@/lib/daily-session";
import { createClient } from "@/lib/supabase/server";
import { BUILD, type TodayAnswer } from "@/lib/today-store";

/**
 * Today's data on its own, to update a page opened from the saved copy.
 * router.refresh() can't do this: when it fails, or after a deploy, Next loads
 * the page again, and that would open the same saved copy in a loop.
 */
export async function GET() {
  const session = await loadDailySession(await createClient());
  return Response.json({ build: BUILD, session } satisfies TodayAnswer, {
    headers: { "Cache-Control": "no-store" },
  });
}
