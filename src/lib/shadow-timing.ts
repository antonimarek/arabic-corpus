/**
 * Finds where each speaker starts in a recording, from the audio itself.
 *
 * Two clues: speakers are separated by pauses, and longer lines take longer to
 * say. On the seven recordings stamped by hand, seconds = 2.85 + 0.099 * letters
 * with a standard deviation of 0.9 s. That includes the pause after the line.
 */

export const FRAME_MS = 10;
const LINE_BASE_MS = 2850;
const MS_PER_LETTER = 99;
const LINE_SD_MS = 900;
const MIN_PAUSE_MS = 200;
/** The question comes first. Stamped answers begin 4.9 to 7.5 s in. */
export const QUESTION_MS = 6000;
/** A pause this long is as good as any longer one. */
const FULL_PAUSE_MS = 1500;
const PAUSE_WEIGHT = 8;
/** Start slightly early so the first sound is not cut. */
const LEAD_MS = 80;

export type Span = { startMs: number; endMs: number };
export type VoiceMap = { voiced: Uint8Array; frameMs: number };

/** Marks every 10 ms frame as speech or silence. */
export function mapVoice(samples: Float32Array, sampleRate: number): VoiceMap {
  const size = Math.max(1, Math.round((sampleRate * FRAME_MS) / 1000));
  const count = Math.floor(samples.length / size);
  const levels = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    let sum = 0;
    for (let j = i * size; j < (i + 1) * size; j += 1) sum += samples[j]! ** 2;
    levels[i] = Math.max(-80, 10 * Math.log10(sum / size + 1e-9));
  }
  const sorted = Float32Array.from(levels).sort();
  const at = (q: number) => sorted[Math.floor(q * (count - 1))] ?? -80;
  const threshold = Math.max(at(0.95) - 30, Math.min(at(0.05) + 8, at(0.95) - 12));
  return {
    voiced: Uint8Array.from(levels, (level) => (level > threshold ? 1 : 0)),
    frameMs: FRAME_MS,
  };
}

/** Stretches of speech. Gaps shorter than `minPauseMs` count as speech. */
export function speechSpans(
  { voiced, frameMs }: VoiceMap,
  minPauseMs = MIN_PAUSE_MS,
  from = 0,
  to = voiced.length * frameMs,
): Span[] {
  const spans: Span[] = [];
  const last = Math.min(voiced.length, Math.ceil(to / frameMs));
  for (let i = Math.max(0, Math.floor(from / frameMs)); i < last; i += 1) {
    if (!voiced[i]) continue;
    const startMs = i * frameMs;
    const open = spans.at(-1);
    if (open && startMs - open.endMs < minPauseMs) open.endMs = startMs + frameMs;
    else spans.push({ startMs, endMs: startMs + frameMs });
  }
  // Clicks and breaths are not speech.
  return spans.filter((span) => span.endMs - span.startMs >= 60);
}

/** Letters, with digits counted as the words they are read as. */
export function spokenLength(arabic: string): number {
  const letters = arabic.match(/[\u0621-\u064a]/g)?.length ?? 0;
  const digits = arabic.match(/[0-9\u0660-\u0669]/g)?.length ?? 0;
  return letters + digits * 3;
}

/**
 * Picks one speech start per line. The recordings open with the question, so
 * the first line is not necessarily the first sound. Null when it can't fit.
 */
export function estimateLineStarts(
  map: VoiceMap,
  lengths: number[],
  introMs?: number,
): { starts: number[]; worstErrorMs: number } | null {
  const spans = speechSpans(map);
  const n = lengths.length;
  if (n === 0 || spans.length < n) return null;
  const endMs = map.voiced.length * map.frameMs;
  const expected = lengths.map((length) => LINE_BASE_MS + MS_PER_LETTER * length);

  const pauseCost = spans.map((span, i) => {
    const pause = span.startMs - (i === 0 ? 0 : spans[i - 1]!.endMs);
    return -PAUSE_WEIGHT * Math.min(1, pause / FULL_PAUSE_MS);
  });
  const misfit = (durationMs: number, line: number) =>
    ((durationMs - expected[line]!) / LINE_SD_MS) ** 2 / 2;

  // best[line][span]: cheapest way for `line` to start at `span`.
  let best = spans.map(
    (span, i) =>
      pauseCost[i]! +
      (introMs == null ? 0 : ((span.startMs - introMs) / LINE_SD_MS) ** 2 / 2),
  );
  const cameFrom: number[][] = [];
  for (let line = 1; line < n; line += 1) {
    const next = spans.map(() => Infinity);
    const from = spans.map(() => -1);
    for (let j = line; j < spans.length; j += 1) {
      for (let i = line - 1; i < j; i += 1) {
        const cost =
          best[i]! +
          misfit(spans[j]!.startMs - spans[i]!.startMs, line - 1) +
          pauseCost[j]!;
        if (cost < next[j]!) {
          next[j] = cost;
          from[j] = i;
        }
      }
    }
    cameFrom.push(from);
    best = next;
  }
  const total = best.map((cost, j) => cost + misfit(endMs - spans[j]!.startMs, n - 1));
  let j = total.indexOf(Math.min(...total));
  if (!Number.isFinite(total[j])) return null;

  const picked = [j];
  for (let line = n - 2; line >= 0; line -= 1) {
    j = cameFrom[line]![j]!;
    picked.unshift(j);
  }
  const starts = picked.map((k) => Math.max(0, spans[k]!.startMs - LEAD_MS));
  const errors = starts.map((start, i) =>
    Math.abs((starts[i + 1] ?? endMs) - start - expected[i]!),
  );
  return { starts, worstErrorMs: Math.max(...errors) };
}

const SHORT_MS = 900;
const PHRASE_MAX_MS = 2600;

/** Splits one line at its own pauses into pieces short enough to repeat. */
export function phraseSpans(map: VoiceMap, line: Span): Span[] {
  const phrases: Span[] = [];
  for (const span of speechSpans(map, 180, line.startMs, line.endMs)) {
    const open = phrases.at(-1);
    const joined = open ? span.endMs - open.startMs : Infinity;
    const eitherShort =
      open != null &&
      Math.min(open.endMs - open.startMs, span.endMs - span.startMs) < SHORT_MS;
    if (open && (joined <= PHRASE_MAX_MS || (eitherShort && joined <= PHRASE_MAX_MS * 1.4)))
      open.endMs = span.endMs;
    else phrases.push({ ...span });
  }
  // A little air on both sides, without reaching into the neighbour.
  return phrases.map((span, i) => ({
    startMs: Math.max(line.startMs, (phrases[i - 1]?.endMs ?? 0) + 20, span.startMs - LEAD_MS),
    endMs: Math.min(line.endMs, (phrases[i + 1]?.startMs ?? Infinity) - 20, span.endMs + 140),
  }));
}
