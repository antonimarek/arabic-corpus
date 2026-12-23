import { notFound } from "next/navigation";

import { ShadowPlayer } from "@/components/shadow-player";
import { loadShadowText } from "@/lib/shadow";
import { createClient } from "@/lib/supabase/server";

export default async function ShadowTextPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const text = await loadShadowText(await createClient(), id);
  if (!text) notFound();
  return <ShadowPlayer text={text} />;
}
