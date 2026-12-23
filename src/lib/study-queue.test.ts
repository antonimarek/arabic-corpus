import { describe, expect, it } from "vitest";

import type { StudyCard } from "@/lib/study-cards";
import { advance, initialSteps, itemsLeft } from "@/lib/study-queue";

const card = (key: string, kind: "due" | "new", mode: StudyCard["mode"] = "recall") =>
  ({ key, kind, mode }) as StudyCard;
const ids = (steps: { id: string }[]) => steps.map((s) => s.id);

describe("study queue", () => {
  it("spreads new items through the reviews", () => {
    const steps = initialSteps([
      ...["a", "b", "c", "d"].map((k) => card(k, "due")),
      card("n", "new"),
    ]);
    expect(steps.map((s) => s.card.key)).toEqual(["a", "b", "n", "c", "d"]);
  });

  it("shows a new item before asking it, a few cards later", () => {
    const steps = initialSteps(["n", "o", "p", "q", "r"].map((k) => card(k, "new")));
    expect(steps[0]!.phase).toBe("meet");
    const next = advance(steps, "met");
    expect(next[3]!.id).toBe("n:ask:0");
    expect(itemsLeft(next)).toBe(5);
  });

  it("brings a missed card back as recall, at most twice", () => {
    let steps = initialSteps([card("a", "due", "produce")]);
    steps = advance(steps, "again");
    expect(steps[0]!.card.mode).toBe("recall");
    steps = advance(steps, "again");
    expect(ids(steps)).toEqual(["a:ask:2"]);
    expect(advance(steps, "again")).toEqual([]);
  });

  it("finishes a card on any other grade", () => {
    const steps = initialSteps([card("a", "due"), card("b", "due")]);
    expect(ids(advance(steps, "hard"))).toEqual(["b:ask:0"]);
  });
});
