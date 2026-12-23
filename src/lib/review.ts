import {
  createEmptyCard,
  fsrs,
  Rating,
  State,
  type Card,
  type Grade,
} from "ts-fsrs";

export const DAILY_NEW_CAP = 5;

export type ReviewGrade = "again" | "hard" | "good" | "easy";

export type StoredCard = {
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review_at: string | null;
};

const scheduler = fsrs({ request_retention: 0.9 });

const GRADE: Record<ReviewGrade, Grade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

export function parseReviewGrade(raw: string): ReviewGrade | null {
  if (raw === "again" || raw === "hard" || raw === "good" || raw === "easy") {
    return raw;
  }
  return null;
}

export function startOfUtcDay(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

export function enrollDueAt(now: Date, enrolledNewToday: number): Date {
  if (enrolledNewToday < DAILY_NEW_CAP) return now;
  const tomorrow = startOfUtcDay(now);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return tomorrow;
}

function toStored(card: Card): StoredCard {
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review_at: card.last_review?.toISOString() ?? null,
  };
}

function toCard(stored: StoredCard): Card {
  return {
    due: new Date(stored.due),
    stability: stored.stability,
    difficulty: stored.difficulty,
    elapsed_days: stored.elapsed_days,
    scheduled_days: stored.scheduled_days,
    learning_steps: stored.learning_steps,
    reps: stored.reps,
    lapses: stored.lapses,
    state: stored.state,
    last_review: stored.last_review_at
      ? new Date(stored.last_review_at)
      : undefined,
  };
}

export function newStoredCard(now = new Date()): StoredCard {
  return toStored(createEmptyCard(now));
}

export function gradeStoredCard(
  stored: StoredCard,
  grade: ReviewGrade,
  now = new Date(),
): StoredCard {
  const result = scheduler.next(toCard(stored), now, GRADE[grade]);
  return toStored(result.card);
}

/** Next interval for each grade, as short button labels. */
export function previewIntervals(
  stored: StoredCard,
  now = new Date(),
): Record<ReviewGrade, string> {
  const preview = scheduler.repeat(toCard(stored), now);
  const label = (grade: ReviewGrade) =>
    formatInterval(preview[GRADE[grade]].card.due.getTime() - now.getTime());
  return {
    again: label("again"),
    hard: label("hard"),
    good: label("good"),
    easy: label("easy"),
  };
}

export function formatInterval(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d`;
  if (days < 365) return `${Math.round(days / 30)}mo`;
  return `${(days / 365).toFixed(1).replace(".0", "")}y`;
}

const DAY_MS = 86_400_000;

/**
 * Card for an item sorted as "still know it". Remembering a word without any
 * scheduled practice is itself evidence of a strong memory, so it starts at
 * ~3 weeks of stability. Due dates are spread over 2-5 weeks so that sorting
 * 200 words in one sitting does not make 200 reviews land on one day.
 */
export function knownStoredCard(now: Date, seed: string): StoredCard {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const days = 14 + (h % 22);
  return {
    ...newStoredCard(now),
    due: new Date(now.getTime() + days * DAY_MS).toISOString(),
    stability: 21,
    difficulty: 4,
    scheduled_days: days,
    reps: 1,
    state: State.Review,
    last_review_at: now.toISOString(),
  };
}

export type WeekDay = { day: string; count: number };

/** The last seven days, oldest first, with cards reviewed on each. */
export function weekActivity(activeDays: string[], now = new Date()): WeekDay[] {
  const counts = new Map<string, number>();
  for (const day of activeDays) counts.set(day, (counts.get(day) ?? 0) + 1);
  return Array.from({ length: 7 }, (_, i) => {
    const day = dayKey(new Date(startOfUtcDay(now).getTime() - (6 - i) * DAY_MS));
    return { day, count: counts.get(day) ?? 0 };
  });
}

/** Full days since the last review, or null if there was none. */
export function daysSince(lastDay: string | undefined, now = new Date()): number | null {
  if (!lastDay) return null;
  return Math.round(
    (startOfUtcDay(now).getTime() - Date.parse(`${lastDay}T00:00:00Z`)) / DAY_MS,
  );
}

// ---------------------------------------------------------------------------
// Daily session: capped queue, backlog spreading, streak
// ---------------------------------------------------------------------------

export const DAILY_DUE_CAP = 15;
export const MORE_BATCH = 5;

export type DueStub = { id: string; due: string; state: number };

/** FSRS states: 1 Learning, 3 Relearning — short intervals, review first. */
function isLearning(state: number): boolean {
  return state === 1 || state === 3;
}

/** Priority order: learning/relearning first, then most overdue first. */
export function orderDue<T extends DueStub>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const learn = Number(isLearning(b.state)) - Number(isLearning(a.state));
    if (learn !== 0) return learn;
    return a.due.localeCompare(b.due);
  });
}

/**
 * Overflow protection. Spread an overdue pile over the coming days at most
 * `perDay` per day instead of dumping it all on today. Day 0 is today and
 * gets whatever is left of today's cap. Read-time only: nothing in the DB is
 * rescheduled; unpicked cards simply wait, and grading moves them on.
 */
export function spreadBacklog<T extends DueStub>(
  items: T[],
  {
    perDay = DAILY_DUE_CAP,
    reviewedToday = 0,
  }: { perDay?: number; reviewedToday?: number } = {},
): T[][] {
  const ordered = orderDue(items);
  const days: T[][] = [];
  const todayRoom = Math.max(0, perDay - reviewedToday);
  days.push(ordered.slice(0, todayRoom));
  for (let i = todayRoom; i < ordered.length; i += perDay) {
    days.push(ordered.slice(i, i + perDay));
  }
  return days;
}

/** Due cards for today's session, after the cap and what's done today. */
export function pickTodayDue<T extends DueStub>(
  items: T[],
  reviewedToday: number,
  perDay = DAILY_DUE_CAP,
): T[] {
  return spreadBacklog(items, { perDay, reviewedToday })[0] ?? [];
}

/** New cards still allowed today. */
export function newSlotsLeft(enrolledToday: number, cap = DAILY_NEW_CAP): number {
  return Math.max(0, cap - enrolledToday);
}

function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Consecutive active days ending today (or yesterday, so an unfinished today
 * never shows as broken). One graded card counts as a day done.
 */
export function streakDays(activeDays: string[], now = new Date()): number {
  const set = new Set(activeDays);
  const cursor = startOfUtcDay(now);
  if (!set.has(dayKey(cursor))) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  let streak = 0;
  while (set.has(dayKey(cursor))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}
