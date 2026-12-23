import { linePlaybackWindow, normalizeLineStarts } from "@/lib/audio";
import { signedTextAudioUrl } from "@/lib/audio-storage";
import { extraForms, pairLabel, posKind, citationArabic, citationSlotForPos } from "@/lib/citation";
import type { CorpusClient } from "@/lib/corpus/write";
import {
  DAILY_DUE_CAP,
  daysSince,
  MORE_BATCH,
  newSlotsLeft,
  newStoredCard,
  orderDue,
  pickTodayDue,
  previewIntervals,
  startOfUtcDay,
  streakDays,
  weekActivity,
  type StoredCard,
  type WeekDay,
} from "@/lib/review";
import {
  cardKey,
  findEntry,
  glossWords,
  lexiconIndex,
  mixNew,
  pickMode,
  wordUsage,
  type LexiconEntry,
  type StudyCard,
  type StudyItemType,
} from "@/lib/study-cards";
import { tokenizeArabic } from "@/lib/match-arabic";

/** Memory at or above this many days of FSRS stability counts as solid. */
const SOLID_STABILITY = 21;

export type StudyProgress = {
  solid: number;
  learning: number;
  unseen: number;
};

export type DailySession = {
  cards: StudyCard[];
  /** When the queue was built. Grades made later than this hide a card. */
  loadedAt: number;
  /** Distinct cards graded today before this page load. */
  doneToday: number;
  streak: number;
  week: WeekDay[];
  /** Days since the last review, null if never. */
  idleDays: number | null;
  progress: StudyProgress;
  /** Words and phrases that were never reviewed or sorted. */
  sortable: number;
  /** Sentences left out because they have no translation to check against. */
  untranslated: number;
};

type StudyItem = {
  type: StudyItemType;
  id: string;
  arabic: string;
  meanings: string[];
  forms: { label: string; arabic: string }[];
  createdAt: string;
  textId: string | null;
  sourceLine: number | null;
};

type ReviewRow = StoredCard & {
  id: string;
  key: string;
};

type Corpus = {
  items: Map<string, StudyItem>;
  reviews: Map<string, ReviewRow>;
  index: ReturnType<typeof lexiconIndex>;
  usage: ReturnType<typeof wordUsage>;
  untranslated: number;
};

const PAGE = 1000;

/** PostgREST returns at most 1000 rows per request. */
async function allRows<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE) return rows;
  }
}

/** English first, then the rest, without repeats ("to fix" / "to fix in place"). */
function uniqueMeanings(
  senses: { gloss: string; lang: string; created_at: string }[],
): string[] {
  const sorted = [...senses].sort((a, b) => {
    const lang = Number(b.lang === "en") - Number(a.lang === "en");
    return lang !== 0 ? lang : a.created_at.localeCompare(b.created_at);
  });
  const kept: string[] = [];
  for (const { gloss } of sorted) {
    const value = gloss.trim();
    if (!value) continue;
    const lower = value.toLowerCase();
    if (kept.some((other) => other.toLowerCase().includes(lower))) continue;
    kept.push(value);
  }
  return kept;
}

async function loadCorpus(supabase: CorpusClient): Promise<Corpus> {
  const [vocabulary, structures, examples, reviewRows] = await Promise.all([
    allRows((from, to) =>
      supabase
        .from("vocabulary")
        .select(
          "id, arabic, part_of_speech, created_at, vocabulary_senses(gloss, lang, created_at), vocabulary_forms(id, arabic, slot)",
        )
        .order("id")
        .range(from, to),
    ),
    allRows((from, to) =>
      supabase
        .from("structures")
        .select("id, arabic_form, meaning, created_at")
        .order("id")
        .range(from, to),
    ),
    allRows((from, to) =>
      supabase
        .from("examples")
        .select("id, arabic, translation, text_id, source_line, created_at")
        .order("id")
        .range(from, to),
    ),
    allRows((from, to) =>
      supabase
        .from("review_items")
        .select(
          "id, example_id, vocabulary_id, structure_id, due, stability, difficulty, elapsed_days, scheduled_days, learning_steps, reps, lapses, state, last_review_at",
        )
        .order("id")
        .range(from, to),
    ),
  ]);

  const items = new Map<string, StudyItem>();
  const lexicon: LexiconEntry[] = [];
  for (const row of vocabulary) {
    const meanings = uniqueMeanings(row.vocabulary_senses ?? []);
    if (meanings.length === 0) continue;
    const forms = row.vocabulary_forms ?? [];
    const slot = citationSlotForPos(row.part_of_speech);
    const pair = slot ? citationArabic(forms, slot) : null;
    const label = pairLabel(posKind(row.part_of_speech));
    items.set(cardKey("word", row.id), {
      type: "word",
      id: row.id,
      arabic: row.arabic,
      meanings,
      forms: pair && label ? [{ label, arabic: pair }] : [],
      createdAt: row.created_at,
      textId: null,
      sourceLine: null,
    });
    lexicon.push({
      id: row.id,
      arabic: row.arabic,
      gloss: meanings[0]!,
      forms: [...(pair ? [pair] : []), ...extraForms(forms).map((f) => f.arabic)],
    });
  }
  for (const row of structures) {
    const arabic = row.arabic_form?.trim();
    const meaning = row.meaning?.trim();
    if (!arabic || !meaning) continue;
    items.set(cardKey("phrase", row.id), {
      type: "phrase",
      id: row.id,
      arabic,
      meanings: [meaning],
      forms: [],
      createdAt: row.created_at,
      textId: null,
      sourceLine: null,
    });
  }
  let untranslated = 0;
  for (const row of examples) {
    const meaning = row.translation?.trim();
    // Without a translation there is nothing to check an answer against.
    if (!meaning) {
      untranslated += 1;
      continue;
    }
    items.set(cardKey("sentence", row.id), {
      type: "sentence",
      id: row.id,
      arabic: row.arabic,
      meanings: [meaning],
      forms: [],
      createdAt: row.created_at,
      textId: row.text_id,
      sourceLine: row.source_line,
    });
  }

  const reviews = new Map<string, ReviewRow>();
  for (const row of reviewRows) {
    const key = row.vocabulary_id
      ? cardKey("word", row.vocabulary_id)
      : row.structure_id
        ? cardKey("phrase", row.structure_id)
        : cardKey("sentence", row.example_id ?? "");
    if (items.has(key)) reviews.set(key, { ...row, key });
  }

  const index = lexiconIndex(lexicon);
  return { items, reviews, index, usage: wordUsage(examples, index), untranslated };
}

/**
 * Items never reviewed, best first. Words: how often they turn up in your own
 * texts. Sentences: how many of their words you have already met. Items
 * marked "learn again" while sorting (enrolled, still state 0) go first.
 */
function newPools(corpus: Corpus): Record<StudyItemType, StudyItem[]> {
  const met = (item: StudyItem) => {
    const tokens = tokenizeArabic(item.arabic);
    if (tokens.length === 0) return 0;
    const hits = tokens.filter((token) => {
      const entry = findEntry(token.surface, corpus.index);
      const review = entry && corpus.reviews.get(cardKey("word", entry.id));
      return Boolean(review && review.state !== 0);
    });
    return hits.length / tokens.length;
  };
  const pools: Record<StudyItemType, { item: StudyItem; rank: number[] }[]> = {
    word: [],
    phrase: [],
    sentence: [],
  };
  for (const [key, item] of corpus.items) {
    const review = corpus.reviews.get(key);
    if (review && review.state !== 0) continue;
    const marked = review ? 0 : 1;
    pools[item.type].push({
      item,
      rank:
        item.type === "word"
          ? [marked, -(corpus.usage.get(item.id)?.count ?? 0)]
          : [marked, -met(item), item.arabic.length],
    });
  }
  const sorted = (type: StudyItemType) =>
    pools[type]
      .sort((a, b) => {
        for (let i = 0; i < a.rank.length; i += 1) {
          const diff = a.rank[i]! - b.rank[i]!;
          if (diff !== 0) return diff;
        }
        return b.item.createdAt.localeCompare(a.item.createdAt);
      })
      .map((row) => row.item);
  return {
    word: sorted("word"),
    phrase: sorted("phrase"),
    sentence: sorted("sentence"),
  };
}

async function toCards(
  supabase: CorpusClient,
  corpus: Corpus,
  picked: StudyItem[],
  now: Date,
): Promise<StudyCard[]> {
  const textIds = [
    ...new Set(picked.map((i) => i.textId).filter((id): id is string => Boolean(id))),
  ];
  const texts = new Map<
    string,
    {
      title: string;
      audioUrl: string | null;
      starts: (number | null)[];
      durationMs: number | null;
    }
  >();
  if (textIds.length > 0) {
    const { data, error } = await supabase
      .from("texts")
      .select("id, title, audio_path, audio_duration_ms, audio_line_starts_ms")
      .in("id", textIds);
    if (error) throw new Error(error.message);
    await Promise.all(
      (data ?? []).map(async (text) => {
        texts.set(text.id, {
          title: text.title,
          audioUrl: await signedTextAudioUrl(supabase, text.audio_path),
          starts: normalizeLineStarts(text.audio_line_starts_ms),
          durationMs: text.audio_duration_ms,
        });
      }),
    );
  }

  return picked.map((item) => {
    const key = cardKey(item.type, item.id);
    const review = corpus.reviews.get(key) ?? null;
    const fresh = !review || review.state === 0;
    const text = item.textId ? texts.get(item.textId) : undefined;
    const span =
      text && item.sourceLine != null
        ? linePlaybackWindow(text.starts, item.sourceLine, text.durationMs)
        : null;
    const usage =
      item.type === "word" ? corpus.usage.get(item.id)?.best : undefined;
    return {
      key,
      type: item.type,
      itemId: item.id,
      kind: fresh ? "new" : "due",
      mode: pickMode(item.type, item.arabic, review),
      arabic: item.arabic,
      meaning: item.meanings[0]!,
      moreMeanings: item.meanings.slice(1),
      forms: item.forms,
      usage: usage
        ? { arabic: usage.arabic, translation: usage.translation }
        : null,
      words: item.type === "word" ? [] : glossWords(item.arabic, corpus.index),
      textId: item.textId,
      textTitle: text?.title ?? null,
      sourceLine: item.sourceLine,
      // Only a stamped line is worth playing: without a start time the button
      // would play the whole recording from the top.
      audioUrl: span ? (text?.audioUrl ?? null) : null,
      startMs: span?.startMs ?? null,
      endMs: span?.endMs ?? null,
      next: previewIntervals(fresh ? newStoredCard(now) : review, now),
    } satisfies StudyCard;
  });
}

async function loadLog(supabase: CorpusClient) {
  const { data, error } = await supabase
    .from("review_log")
    .select("review_item_id, was_new, reviewed_on, source")
    .order("reviewed_on", { ascending: false })
    .limit(1000);
  // Streak/cap bookkeeping is non-critical: never block the cards on it.
  if (error) {
    console.error("review_log unavailable:", error.message);
    return [];
  }
  return data ?? [];
}

/** Days with practice that grades no card (shadowing). */
async function loadStudyDays(supabase: CorpusClient): Promise<string[]> {
  const { data, error } = await supabase
    .from("study_days")
    .select("day")
    .order("day", { ascending: false })
    .limit(1000);
  if (error) {
    console.error("study_days unavailable:", error.message);
    return [];
  }
  return (data ?? []).map((row) => row.day);
}

function dueReviews(corpus: Corpus, now: Date): ReviewRow[] {
  const at = now.getTime();
  return [...corpus.reviews.values()].filter(
    (row) => row.state !== 0 && Date.parse(row.due) <= at,
  );
}

function itemsOf(corpus: Corpus, rows: ReviewRow[]): StudyItem[] {
  return rows.map((row) => corpus.items.get(row.key)!);
}

export async function loadDailySession(
  supabase: CorpusClient,
  now = new Date(),
): Promise<DailySession> {
  const [corpus, log, studyDays] = await Promise.all([
    loadCorpus(supabase),
    loadLog(supabase),
    loadStudyDays(supabase),
  ]);
  const today = startOfUtcDay(now).toISOString().slice(0, 10);
  const todayRows = log.filter(
    (row) => row.reviewed_on === today && row.source !== "sort",
  );
  const distinct = (rows: typeof todayRows) =>
    new Set(rows.map((row) => row.review_item_id)).size;
  const newToday = new Set(
    todayRows.filter((row) => row.was_new).map((row) => row.review_item_id),
  );

  const due = pickTodayDue(
    dueReviews(corpus, now),
    // Second looks at today's new cards don't use up the review cap.
    distinct(todayRows.filter((row) => !newToday.has(row.review_item_id))),
    DAILY_DUE_CAP,
  );
  const pools = newPools(corpus);
  const fresh = mixNew(pools, newSlotsLeft(newToday.size));
  // Latest first: idleDays reads the first one.
  const days = [...log.map((row) => row.reviewed_on), ...studyDays].sort().reverse();

  let solid = 0;
  let learning = 0;
  for (const row of corpus.reviews.values()) {
    if (row.state === 0) continue;
    if (row.state === 2 && row.stability >= SOLID_STABILITY) solid += 1;
    else learning += 1;
  }

  return {
    cards: await toCards(supabase, corpus, [...itemsOf(corpus, due), ...fresh], now),
    loadedAt: now.getTime(),
    doneToday: distinct(todayRows),
    streak: streakDays(days, now),
    week: weekActivity(days, now),
    idleDays: daysSince(days[0], now),
    progress: { solid, learning, unseen: corpus.items.size - solid - learning },
    sortable: sortItems(corpus).length,
    untranslated: corpus.untranslated,
  };
}

/** "+5 more": next due cards past today's cap, else new ones (cap waived). */
export async function loadMoreCards(
  supabase: CorpusClient,
  excludeKeys: string[],
  now = new Date(),
): Promise<StudyCard[]> {
  const corpus = await loadCorpus(supabase);
  const skip = new Set(excludeKeys);
  const due = orderDue(
    dueReviews(corpus, now).filter((row) => !skip.has(row.key)),
  ).slice(0, MORE_BATCH);
  const pools = newPools(corpus);
  for (const type of ["word", "phrase", "sentence"] as const) {
    pools[type] = pools[type].filter((item) => !skip.has(cardKey(type, item.id)));
  }
  const fresh = mixNew(pools, MORE_BATCH - due.length);
  return toCards(supabase, corpus, [...itemsOf(corpus, due), ...fresh], now);
}

export type SortItem = {
  key: string;
  type: "word" | "phrase";
  itemId: string;
  arabic: string;
  meaning: string;
};

function sortItems(corpus: Corpus): SortItem[] {
  const pools = newPools(corpus);
  return (["word", "phrase"] as const).flatMap((type) =>
    pools[type]
      .filter((item) => !corpus.reviews.has(cardKey(type, item.id)))
      .map((item) => ({
        key: cardKey(type, item.id),
        type,
        itemId: item.id,
        arabic: item.arabic,
        meaning: item.meanings.slice(0, 2).join(" · "),
      })),
  );
}

export async function loadSortItems(supabase: CorpusClient): Promise<SortItem[]> {
  return sortItems(await loadCorpus(supabase));
}
