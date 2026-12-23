import { describe, expect, it } from "vitest";

import {
  buildTiles,
  glossWords,
  isBuilt,
  lexiconIndex,
  mixNew,
  pickMode,
  shuffleTiles,
  wordUsage,
  type StudyItemType,
} from "@/lib/study-cards";

const lexicon = lexiconIndex([
  { id: "house", arabic: "بيت", gloss: "house", forms: ["بيوت"] },
  { id: "with", arabic: "مع", gloss: "with", forms: [] },
  { id: "soon", arabic: "بعد شوي", gloss: "in a little while", forms: [] },
]);

describe("pickMode", () => {
  const sentence = "أنا بحب منظر البحر";
  it("starts every item with plain recall", () => {
    expect(pickMode("word", "بيت", null)).toBe("recall");
    expect(pickMode("sentence", sentence, { state: 1, stability: 30 })).toBe("recall");
  });
  it("gets harder as memory gets stronger", () => {
    expect(pickMode("word", "بيت", { state: 2, stability: 7 })).toBe("produce");
    expect(pickMode("sentence", sentence, { state: 2, stability: 3 })).toBe("build");
    expect(pickMode("sentence", sentence, { state: 2, stability: 14 })).toBe("produce");
  });
  it("never asks to order something without one right order", () => {
    expect(pickMode("phrase", "قصدَك / قصدي", { state: 2, stability: 5 })).toBe("recall");
  });
});

describe("ordering exercise", () => {
  it("skips templates, pairs, and items that are too short or long", () => {
    for (const arabic of [
      "رجّع [شي] على البيت",
      "وأنت مرتاح - مريح",
      "تصبح على خير :: وإنت من أهله",
      "بعد شوي",
      "كلمة ".repeat(12),
    ]) {
      expect(buildTiles(arabic)).toEqual([]);
    }
  });
  it("never deals the tiles already solved, and deals them the same way twice", () => {
    for (const seed of ["a", "b", "c", "d", "e", "f"]) {
      const tiles = ["انا", "بحب", "البحر"];
      const order = shuffleTiles(tiles, seed);
      expect([...order].sort()).toEqual([0, 1, 2]);
      expect(order).not.toEqual([0, 1, 2]);
      expect(shuffleTiles(tiles, seed)).toEqual(order);
    }
  });
  it("treats repeated words as interchangeable", () => {
    const tiles = ["شوي", "بعد", "شوي"];
    expect(isBuilt(tiles, [2, 1, 0])).toBe(true);
    expect(isBuilt(tiles, [1, 0, 2])).toBe(false);
    expect(isBuilt(tiles, [0, 1])).toBe(false);
  });
});

describe("corpus lookups", () => {
  it("glosses words through forms and attached particles", () => {
    expect(glossWords("مع البيوت كبيرة", lexicon)).toEqual([
      { surface: "مع", gloss: "with" },
      { surface: "البيوت", gloss: "house" },
      { surface: "كبيرة", gloss: null },
    ]);
  });
  it("counts use per sentence and prefers a translated example", () => {
    const usage = wordUsage(
      [
        { id: "1", arabic: "البيت كبير كتير", translation: null },
        { id: "2", arabic: "رحت على البيت بيت خالي", translation: "I went" },
      ],
      lexicon,
    );
    expect(usage.get("house")?.count).toBe(2);
    expect(usage.get("house")?.best.id).toBe("2");
  });
});

describe("mixNew", () => {
  const pool = (type: StudyItemType, n: number) =>
    Array.from({ length: n }, (_, i) => ({ type, id: `${type}${i}` }));
  it("teaches mostly words, plus a phrase and a sentence", () => {
    const picked = mixNew(
      { word: pool("word", 9), phrase: pool("phrase", 9), sentence: pool("sentence", 9) },
      5,
    );
    expect(picked.map((p) => p.id)).toEqual([
      "word0", "phrase0", "word1", "sentence0", "word2",
    ]);
  });
  it("fills up from other kinds and stops when everything is used", () => {
    const pools = { word: pool("word", 1), phrase: pool("phrase", 2), sentence: [] };
    expect(mixNew(pools, 5)).toHaveLength(3);
    expect(mixNew(pools, 0)).toEqual([]);
  });
});
