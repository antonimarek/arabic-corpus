import type { ReviewGrade } from "@/lib/review";
import type { StudyCard } from "@/lib/study-cards";

/**
 * One screen of the session. A new item is shown first ("meet") and only
 * asked a few cards later: grading something you have never seen measures
 * nothing and teaches little.
 */
export type StudyStep = {
  id: string;
  card: StudyCard;
  phase: "meet" | "ask";
  /** 0 = first time asked in this session. */
  round: number;
};

/** Cards between meeting or missing an item and being asked again. */
const GAP = 3;
/** A missed card comes back at most this often per session. */
const MAX_RETRIES = 2;

const step = (
  card: StudyCard,
  phase: StudyStep["phase"],
  round: number,
): StudyStep => ({ id: `${card.key}:${phase}:${round}`, card, phase, round });

/** Spread new items through the due ones instead of stacking them at the end. */
export function initialSteps(cards: StudyCard[]): StudyStep[] {
  const due = cards.filter((card) => card.kind === "due");
  const fresh = cards.filter((card) => card.kind === "new");
  const every = Math.max(1, Math.floor(due.length / (fresh.length + 1)));
  const steps: StudyStep[] = [];
  let next = 0;
  due.forEach((card, i) => {
    steps.push(step(card, "ask", 0));
    if ((i + 1) % every === 0 && next < fresh.length) {
      steps.push(step(fresh[next]!, "meet", 0));
      next += 1;
    }
  });
  for (; next < fresh.length; next += 1) {
    steps.push(step(fresh[next]!, "meet", 0));
  }
  return steps;
}

function insertAfterGap(steps: StudyStep[], added: StudyStep): StudyStep[] {
  const at = Math.min(GAP, steps.length);
  return [...steps.slice(0, at), added, ...steps.slice(at)];
}

/** Remaining steps after the first one is done. `steps[0]` is on screen. */
export function advance(
  steps: StudyStep[],
  result: "met" | ReviewGrade,
): StudyStep[] {
  const [current, ...rest] = steps;
  if (!current) return [];
  if (result === "met") {
    return insertAfterGap(rest, step(current.card, "ask", 0));
  }
  if (result === "again" && current.round < MAX_RETRIES) {
    // A failed "build" or "produce" is retried as plain recall.
    const card: StudyCard = { ...current.card, mode: "recall" };
    return insertAfterGap(rest, step(card, "ask", current.round + 1));
  }
  return rest;
}

/** Distinct items left, which is what "N left" should count. */
export function itemsLeft(steps: StudyStep[]): number {
  return new Set(steps.map((s) => s.card.key)).size;
}
