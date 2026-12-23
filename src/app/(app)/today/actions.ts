"use server";

import { revalidatePath } from "next/cache";

import {
  enrollDueAt,
  gradeStoredCard,
  knownStoredCard,
  newStoredCard,
  parseReviewGrade,
  type ReviewGrade,
  type StoredCard,
} from "@/lib/review";
import { loadMoreCards } from "@/lib/daily-session";
import type { GradeEntry } from "@/lib/grade-outbox";
import { countEnrolledToday } from "@/lib/session-data";
import { requireUserId } from "@/lib/require-user";
import type { StudyCard, StudyItemType } from "@/lib/study-cards";

// /today is deliberately not revalidated: the session keeps its own optimistic
// state, and revalidating the current path re-renders the whole page in the
// action response (that made every grade wait for a full /today render).
function revalidateReview(textId?: string | null) {
  revalidatePath("/");
  revalidatePath("/examples");
  if (textId) revalidatePath(`/texts/${textId}`);
}

export async function enrollExample(
  exampleId: string,
): Promise<{ error?: string; deferred?: boolean }> {
  const { supabase, userId } = await requireUserId();
  const { data: existing } = await supabase
    .from("review_items")
    .select("id")
    .eq("example_id", exampleId)
    .maybeSingle();
  if (existing) return {};

  const { data: example } = await supabase
    .from("examples")
    .select("id, text_id, translation")
    .eq("id", exampleId)
    .maybeSingle();
  if (!example) return { error: "Example not found." };
  // Today skips sentences it cannot show an answer for.
  if (!example.translation?.trim()) {
    return { error: "Add a translation first, then learn it." };
  }

  const enrolledToday = await countEnrolledToday(supabase);
  const now = new Date();
  const due = enrollDueAt(now, enrolledToday);
  const card = newStoredCard(due);
  const { error } = await supabase.from("review_items").insert({
    owner_id: userId,
    example_id: exampleId,
    due: card.due,
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review_at: card.last_review_at,
  });
  if (error) return { error: error.message };
  revalidateReview(example.text_id);
  return { deferred: due.getTime() > now.getTime() };
}

const CARD_COLUMNS =
  "id, due, stability, difficulty, elapsed_days, scheduled_days, learning_steps, reps, lapses, state, last_review_at, examples(text_id)";

const TARGET_COLUMN = {
  word: "vocabulary_id",
  phrase: "structure_id",
  sentence: "example_id",
} as const satisfies Record<StudyItemType, string>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Grade a card from the text session, which only knows the review id. */
export async function gradeReview(
  reviewId: string,
  gradeRaw: string,
): Promise<{ error?: string }> {
  const grade = parseReviewGrade(gradeRaw);
  if (!grade) return { error: "Unknown grade." };
  const { supabase } = await requireUserId();
  const { data: item, error } = await supabase
    .from("review_items")
    .select(CARD_COLUMNS)
    .eq("id", reviewId)
    .maybeSingle();
  if (error) return { error: error.message };
  if (!item) return { error: "Review item not found." };
  return applyGrade(supabase, item, grade, new Date());
}

type Supabase = Awaited<ReturnType<typeof requireUserId>>["supabase"];

type ReviewItem = StoredCard & {
  id: string;
  examples: { text_id: string | null } | { text_id: string | null }[] | null;
};

async function applyGrade(
  supabase: Supabase,
  { id, examples, ...stored }: ReviewItem,
  grade: ReviewGrade,
  at: Date,
  logId?: string,
): Promise<{ error?: string }> {
  const { error } = await supabase
    .from("review_items")
    .update(gradeStoredCard(stored, grade, at))
    .eq("id", id);
  if (error) return { error: error.message };
  await logReview(supabase, {
    id: logId,
    review_item_id: id,
    grade,
    was_new: stored.state === 0,
    ...reviewedAt(at),
  });
  const example = Array.isArray(examples) ? examples[0] : examples;
  revalidateReview(example?.text_id);
  return {};
}

function reviewedAt(at: Date) {
  const iso = at.toISOString();
  return { reviewed_at: iso, reviewed_on: iso.slice(0, 10) };
}

async function logReview(
  supabase: Supabase,
  row: {
    id?: string;
    review_item_id: string;
    grade: ReviewGrade;
    was_new: boolean;
    source?: "session" | "sort";
    reviewed_at: string;
    reviewed_on: string;
  },
) {
  // Streak + daily cap bookkeeping. A failed log must not fail the grade.
  const { error } = await supabase.from("review_log").insert(row);
  if (error) console.error("review_log insert failed:", error.message);
}

const FOREIGN_KEY_VIOLATION = "23503";

/** The word was deleted before its grade arrived: nothing left to save. */
function insertFailure(error: { code: string; message: string }) {
  return error.code === FOREIGN_KEY_VIOLATION ? {} : { error: error.message };
}

/**
 * Save one grade from the outbox. The entry may arrive late (graded offline)
 * or twice (the first response got lost), so it carries its own time and id.
 * Items are enrolled on their first grade: skipping one never adds it.
 */
export async function saveGrade(entry: GradeEntry): Promise<{ error?: string }> {
  const column = TARGET_COLUMN[entry.type];
  const sent = Date.parse(entry.at);
  // Returning an error makes the outbox retry, which would block every later
  // grade. Entries that can never succeed are dropped instead.
  if (!column || !UUID.test(entry.itemId) || !UUID.test(entry.id) || !sent) {
    console.error("Dropped malformed grade entry.");
    return {};
  }
  const at = new Date(Math.min(sent, Date.now()));
  const { supabase, userId } = await requireUserId();

  const [{ data: logged, error: logError }, { data: item, error: itemError }] =
    await Promise.all([
      supabase.from("review_log").select("id").eq("id", entry.id).maybeSingle(),
      supabase
        .from("review_items")
        .select(CARD_COLUMNS)
        .eq(column, entry.itemId)
        .maybeSingle(),
    ]);
  if (logError) return { error: logError.message };
  if (itemError) return { error: itemError.message };
  if (logged) return {};

  if (entry.grade === "known" || entry.grade === "unsure") {
    // Sorting only places items that have no history yet.
    if (item) return {};
    const known = entry.grade === "known";
    const card = known ? knownStoredCard(at, entry.itemId) : newStoredCard(at);
    const { data: inserted, error } = await supabase
      .from("review_items")
      .insert({ owner_id: userId, [column]: entry.itemId, ...card })
      .select("id")
      .single();
    if (error) return insertFailure(error);
    await logReview(supabase, {
      id: entry.id,
      review_item_id: inserted.id,
      grade: known ? "easy" : "again",
      was_new: true,
      source: "sort",
      ...reviewedAt(at),
    });
    return {};
  }

  const grade = parseReviewGrade(entry.grade);
  if (!grade) return {};
  if (item) return applyGrade(supabase, item, grade, at, entry.id);

  const { data: inserted, error } = await supabase
    .from("review_items")
    .insert({
      owner_id: userId,
      [column]: entry.itemId,
      ...gradeStoredCard(newStoredCard(at), grade, at),
    })
    .select("id, examples(text_id)")
    .single();
  if (error) return insertFailure(error);
  await logReview(supabase, {
    id: entry.id,
    review_item_id: inserted.id,
    grade,
    was_new: true,
    ...reviewedAt(at),
  });
  const example = Array.isArray(inserted.examples)
    ? inserted.examples[0]
    : inserted.examples;
  revalidateReview(example?.text_id);
  return {};
}

export async function moreCards(
  excludeKeys: string[],
): Promise<{ error?: string; cards?: StudyCard[] }> {
  const { supabase } = await requireUserId();
  try {
    return { cards: await loadMoreCards(supabase, excludeKeys.slice(0, 2000)) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Failed." };
  }
}
