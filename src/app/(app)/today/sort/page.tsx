import { SortDeck } from "@/components/sort-deck";
import { loadSortItems } from "@/lib/daily-session";
import { createClient } from "@/lib/supabase/server";

export default async function SortPage() {
  return <SortDeck items={await loadSortItems(await createClient())} />;
}
