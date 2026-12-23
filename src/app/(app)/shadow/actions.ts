"use server";

import { requireUserId } from "@/lib/require-user";

/**
 * Count today as a study day. Safe to repeat. Nothing is revalidated: that
 * would re-render the player with a new audio link while it is playing.
 */
export async function markStudyDay(): Promise<{ error?: string }> {
  const { supabase, userId } = await requireUserId();
  const { error } = await supabase
    .from("study_days")
    .upsert(
      { owner_id: userId, day: new Date().toISOString().slice(0, 10) },
      { onConflict: "owner_id,day", ignoreDuplicates: true },
    );
  return error ? { error: error.message } : {};
}
