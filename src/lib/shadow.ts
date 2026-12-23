import { SHADOW_MAX_MS, normalizeLineStarts } from "@/lib/audio";
import { signedTextAudioUrl } from "@/lib/audio-storage";
import type { CorpusClient } from "@/lib/corpus/write";
import {
  SHWAYY_SOURCE_PREFIX,
  SHWAYY_SPEAKERS,
  canonicalSpeakerAr,
} from "@/lib/import/parsers/shwayy";

export type ShadowLine = {
  /** Line number in the text, from 1. Matches the stamped line starts. */
  number: number;
  arabic: string;
  meaning: string | null;
  speaker: string | null;
  dialect: "Lebanese" | "Syrian" | null;
};

export type ShadowText = {
  id: string;
  title: string;
  lines: ShadowLine[];
  audioUrl: string;
  durationMs: number | null;
  lineStarts: (number | null)[];
  /** The recording opens with the question, before the first line. */
  hasIntro: boolean;
};

const SPEAKER_RE = /^([^:]{1,20}?)\s*:\s*(.+)$/;

export function shadowLines(arabic: string, translation: string | null): ShadowLine[] {
  const rows = arabic.split("\n");
  const meanings = translation?.split("\n") ?? [];
  const aligned = meanings.length === rows.length;
  return rows.flatMap((row, i) => {
    const text = row.trim();
    if (!text) return [];
    const match = SPEAKER_RE.exec(text);
    const known = match
      ? SHWAYY_SPEAKERS.find((s) => s.arabic === canonicalSpeakerAr(match[1]!))
      : undefined;
    const meaning = aligned ? meanings[i]!.trim() : "";
    return [
      {
        number: i + 1,
        arabic: known ? match![2]! : text,
        meaning: (known ? meaning.replace(/^[A-Z]\w+:\s*/, "") : meaning) || null,
        speaker: known?.english ?? null,
        dialect: known?.city ?? null,
      },
    ];
  });
}

export async function loadShadowList(supabase: CorpusClient) {
  const { data, error } = await supabase
    .from("texts")
    .select("id, title, audio_duration_ms")
    .not("audio_path", "is", null)
    .lte("audio_duration_ms", SHADOW_MAX_MS)
    .order("title");
  if (error) throw new Error(error.message);
  return data.map((row) => ({
    id: row.id,
    title: row.title,
    durationMs: row.audio_duration_ms,
  }));
}

export async function loadShadowText(
  supabase: CorpusClient,
  id: string,
): Promise<ShadowText | null> {
  const { data, error } = await supabase
    .from("texts")
    .select(
      "id, title, arabic, translation, source, audio_path, audio_duration_ms, audio_line_starts_ms",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || (data.audio_duration_ms ?? 0) > SHADOW_MAX_MS) return null;
  const audioUrl = await signedTextAudioUrl(supabase, data.audio_path);
  if (!audioUrl) return null;
  return {
    id: data.id,
    title: data.title,
    lines: shadowLines(data.arabic, data.translation),
    audioUrl,
    durationMs: data.audio_duration_ms,
    lineStarts: normalizeLineStarts(data.audio_line_starts_ms),
    hasIntro: data.source?.startsWith(`${SHWAYY_SOURCE_PREFIX} `) ?? false,
  };
}
