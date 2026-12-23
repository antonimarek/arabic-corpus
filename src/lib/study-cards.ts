import { lookupKeysForSurface, tokenizeArabic } from "@/lib/match-arabic";
import type { ReviewGrade } from "@/lib/review";

/** What a card is about. One FSRS schedule per item, whatever the exercise. */
export type StudyItemType = "word" | "phrase" | "sentence";

/**
 * How a card is asked. Same item, harder question as memory gets stronger:
 * recall (Arabic -> meaning), build (order the words), produce (meaning ->
 * say the Arabic).
 */
export type StudyMode = "recall" | "build" | "produce";

export type WordGloss = { surface: string; gloss: string | null };

export type StudyCard = {
  /** Stable client key, `${type}:${itemId}`. */
  key: string;
  type: StudyItemType;
  itemId: string;
  kind: "due" | "new";
  mode: StudyMode;
  arabic: string;
  meaning: string;
  /** Other senses or the second language, already deduplicated. */
  moreMeanings: string[];
  /** Plural / present tense, for words. */
  forms: { label: string; arabic: string }[];
  /** A sentence from the corpus that uses this word. */
  usage: { arabic: string; translation: string | null } | null;
  /** Word-by-word glosses, for sentences and phrases. */
  words: WordGloss[];
  textId: string | null;
  textTitle: string | null;
  sourceLine: number | null;
  audioUrl: string | null;
  startMs: number | null;
  endMs: number | null;
  /** Next interval per grade, shown on the buttons. */
  next: Record<ReviewGrade, string>;
};

export function cardKey(type: StudyItemType, itemId: string): string {
  return `${type}:${itemId}`;
}

const BUILD_MIN = 3;
const BUILD_MAX = 9;

/** Word tiles for "build", or [] when the item doesn't suit the exercise. */
export function buildTiles(arabic: string): string[] {
  // Templates and pairs ("رجّع [شي]", "قصدَك / قصدي", "A :: B", "ارتاح - يرتاح")
  // have no single right order.
  if (/[[\]/()|]|::|\s[-–—]\s/.test(arabic)) return [];
  const tiles = tokenizeArabic(arabic).map((token) => token.surface);
  return tiles.length >= BUILD_MIN && tiles.length <= BUILD_MAX ? tiles : [];
}

export function pickMode(
  type: StudyItemType,
  arabic: string,
  memory: { state: number; stability: number } | null,
): StudyMode {
  // FSRS state 2 = Review. Anything still being (re)learned gets the easy way in.
  if (!memory || memory.state !== 2) return "recall";
  if (type === "word") return memory.stability >= 7 ? "produce" : "recall";
  if (memory.stability >= 14) return "produce";
  if (memory.stability >= 3 && buildTiles(arabic).length > 0) return "build";
  return "recall";
}

/** Deterministic shuffle, so a re-render never reorders tiles mid-exercise. */
export function shuffleTiles(tiles: string[], seed: string): number[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const order = tiles.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9;
    const j = (h >>> 0) % (i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const solved = order.every((tile, i) => tiles[tile] === tiles[i]);
  if (solved && order.length > 1) order.push(order.shift()!);
  return order;
}

/** Repeated words are interchangeable, so compare surfaces, not positions. */
export function isBuilt(tiles: string[], placed: number[]): boolean {
  return (
    placed.length === tiles.length &&
    placed.every((tile, i) => tiles[tile] === tiles[i])
  );
}

export type LexiconEntry = {
  id: string;
  arabic: string;
  gloss: string;
  forms: string[];
};

/** Normalised surface -> entry. The first entry wins on collisions. */
export function lexiconIndex(entries: LexiconEntry[]): Map<string, LexiconEntry> {
  const index = new Map<string, LexiconEntry>();
  for (const entry of entries) {
    for (const surface of [entry.arabic, ...entry.forms]) {
      const tokens = tokenizeArabic(surface);
      if (tokens.length !== 1) continue;
      const key = tokens[0]!.key;
      if (key && !index.has(key)) index.set(key, entry);
    }
  }
  return index;
}

/** Exact form first, then with clitics and person endings peeled off. */
export function findEntry(
  surface: string,
  index: Map<string, LexiconEntry>,
): LexiconEntry | null {
  for (const key of lookupKeysForSurface(surface)) {
    const entry = index.get(key);
    if (entry) return entry;
  }
  return null;
}

export function glossWords(
  arabic: string,
  index: Map<string, LexiconEntry>,
): WordGloss[] {
  return tokenizeArabic(arabic).map((token) => ({
    surface: token.surface,
    gloss: findEntry(token.surface, index)?.gloss ?? null,
  }));
}

export type CorpusSentence = {
  id: string;
  arabic: string;
  translation: string | null;
};

/** For each lexicon entry: how often it occurs, and its best example. */
export function wordUsage(
  sentences: CorpusSentence[],
  index: Map<string, LexiconEntry>,
): Map<string, { count: number; best: CorpusSentence }> {
  const usage = new Map<string, { count: number; best: CorpusSentence }>();
  const better = (a: CorpusSentence, b: CorpusSentence) => {
    if (Boolean(a.translation) !== Boolean(b.translation)) {
      return Boolean(a.translation);
    }
    return a.arabic.length < b.arabic.length;
  };
  for (const sentence of sentences) {
    const tokens = tokenizeArabic(sentence.arabic);
    const seen = new Set<string>();
    for (const token of tokens) {
      const entry = findEntry(token.surface, index);
      if (!entry || seen.has(entry.id)) continue;
      seen.add(entry.id);
      const current = usage.get(entry.id);
      // A one-word "sentence" shows nothing about use.
      const best =
        !current || (tokens.length > 2 && better(sentence, current.best))
          ? sentence
          : current.best;
      usage.set(entry.id, { count: (current?.count ?? 0) + 1, best });
    }
  }
  return usage;
}

/**
 * Which new items to teach: mostly words, with a phrase and a sentence in
 * every five. Falls back to whatever kind still has items.
 */
export function mixNew<T extends { type: StudyItemType }>(
  pools: Record<StudyItemType, T[]>,
  limit: number,
): T[] {
  const pattern: StudyItemType[] = ["word", "phrase", "word", "sentence", "word"];
  const at: Record<StudyItemType, number> = { word: 0, phrase: 0, sentence: 0 };
  const picked: T[] = [];
  for (let i = 0; picked.length < limit; i += 1) {
    const wanted = pattern[i % pattern.length]!;
    const type = [wanted, "word", "phrase", "sentence"].find(
      (t) => at[t as StudyItemType] < pools[t as StudyItemType].length,
    ) as StudyItemType | undefined;
    if (!type) break;
    picked.push(pools[type][at[type]]!);
    at[type] += 1;
  }
  return picked;
}
