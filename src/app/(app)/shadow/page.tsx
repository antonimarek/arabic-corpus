import { ShadowList } from "@/components/shadow-list";
import { loadShadowList } from "@/lib/shadow";
import { createClient } from "@/lib/supabase/server";

export default async function ShadowPage() {
  return <ShadowList texts={await loadShadowList(await createClient())} />;
}
