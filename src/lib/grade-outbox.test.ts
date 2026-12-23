import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GradeOutbox, type GradeEntry } from "@/lib/grade-outbox";

function memoryStore() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}
const entry = (id: string, itemId = id): GradeEntry => ({
  id,
  type: "word",
  itemId,
  grade: "good",
  at: "2026-12-23T10:00:00.000Z",
});

describe("grade outbox", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("keeps grades while offline, then sends them once and in order", async () => {
    let online = false;
    const sent: string[] = [];
    const box = new GradeOutbox(memoryStore(), async (e) => {
      if (!online) throw new TypeError("Load failed");
      sent.push(e.id);
      return {};
    });
    box.add(entry("1"));
    box.add(entry("2"));
    await vi.advanceTimersByTimeAsync(0);
    expect(box.snapshot()).toEqual({ pending: 2, problem: "Load failed" });
    online = true;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(sent).toEqual(["1", "2"]);
    expect(box.snapshot()).toEqual({ pending: 0, problem: null });
  });

  it("survives closing the app", async () => {
    const store = memoryStore();
    new GradeOutbox(store, async () => ({ error: "down" })).add(entry("1"));
    const sent: string[] = [];
    const reopened = new GradeOutbox(store, async (e) => {
      sent.push(e.id);
      return {};
    });
    await reopened.flush();
    expect(sent).toEqual(["1"]);
  });

  it("hides cards finished after the page was built, or not sent yet", () => {
    const box = new GradeOutbox(memoryStore(), () => new Promise(() => {}));
    box.markDone("word:old", 100);
    box.markDone("word:done", 300);
    box.add(entry("1", "unsent"));
    const cards = ["word:old", "word:done", "word:unsent"].map((key) => ({ key }));
    expect(box.withoutDone(cards, 200)).toEqual([{ key: "word:old" }]);
  });
});
