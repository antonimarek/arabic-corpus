import { describe, expect, it } from "vitest";

import {
  QUESTION_MS,
  estimateLineStarts,
  mapVoice,
  phraseSpans,
  speechSpans,
  spokenLength,
} from "@/lib/shadow-timing";

const RATE = 8000;

/** Line starts stamped by hand, with letters per line. */
const STAMPED = [
  { d: 83736, st: [4932, 12584, 20181, 26273, 35093, 42768, 49276, 59875, 67736, 75884], n: [47, 41, 49, 52, 39, 43, 57, 60, 50, 48] },
  { d: 91032, st: [6028, 13230, 22501, 31095, 39078, 47710, 55344, 64159, 71399, 83714], n: [68, 71, 58, 45, 57, 55, 56, 60, 80, 49] },
  { d: 82944, st: [6097, 12248, 18994, 26877, 33550, 41762, 49182, 56960, 65278, 75074], n: [46, 42, 47, 40, 46, 45, 53, 52, 66, 45] },
  { d: 81576, st: [5460, 10775, 17587, 24589, 33261, 40071, 48017, 57053, 64623, 72476], n: [34, 47, 46, 51, 43, 51, 66, 55, 47, 48] },
  { d: 82728, st: [5862, 12678, 20065, 27332, 35783, 43619, 50141, 57174, 64024, 73760], n: [47, 43, 45, 47, 54, 42, 44, 54, 63, 66] },
  { d: 81696, st: [6113, 14267, 19378, 26164, 33316, 41004, 49724, 56143, 62438, 73582], n: [51, 51, 41, 43, 48, 71, 37, 48, 62, 51] },
  { d: 91488, st: [7543, 15398, 23299, 31894, 38876, 47126, 55517, 65591, 72688, 82599], n: [51, 56, 52, 41, 54, 55, 58, 46, 60, 45] },
];

function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** Noise bursts at the stamped starts, with pauses inside the lines too. */
function fakeRecording(
  { d, st }: (typeof STAMPED)[number],
  seed: number,
  gapMs: number,
  noise = 0.001,
) {
  const rnd = random(seed);
  const samples = new Float32Array((d * RATE) / 1000);
  for (let i = 0; i < samples.length; i += 1) samples[i] = (rnd() - 0.5) * noise;
  const talk = (from: number, to: number) => {
    let t = from;
    while (t < to - 150) {
      const end = Math.min(to, t + 900 + rnd() * 1800);
      for (let i = Math.floor((t * RATE) / 1000); i < (end * RATE) / 1000; i += 1) {
        samples[i] = (rnd() - 0.5) * 0.6 * (0.55 + 0.45 * Math.sin((i / RATE) * 25));
      }
      // A pause at the very end would stretch the gap between speakers.
      t = end + 150 + rnd() * 550;
      if (t > to - 500) break;
    }
  };
  talk(400, 1900);
  talk(2500, st[0]! - gapMs);
  st.forEach((start, i) => talk(start, (st[i + 1] ?? d) - gapMs * (0.8 + rnd() * 0.4)));
  return samples;
}

describe("estimateLineStarts", () => {
  // Pauses inside the fake lines go up to 0.7 s.
  it.each([
    ["clear pauses", 2000, 0.001, 1],
    ["background noise", 2000, 0.03, 1],
    ["pauses hard to tell apart", 1000, 0.001, 0.95],
  ])("finds the stamped starts with %s", (_name, gap, noise, share) => {
    let right = 0;
    let lines = 0;
    for (let seed = 1; seed <= 21; seed += 1) {
      const text = STAMPED[seed % STAMPED.length]!;
      const map = mapVoice(fakeRecording(text, seed, gap, noise), RATE);
      const { starts } = estimateLineStarts(map, text.n, QUESTION_MS)!;
      right += starts.filter((start, i) => Math.abs(start - text.st[i]!) < 200).length;
      lines += starts.length;
    }
    expect(right / lines).toBeGreaterThanOrEqual(share);
  });

  it("gives up when there is less speech than lines", () => {
    const map = mapVoice(new Float32Array(RATE * 5), RATE);
    expect(estimateLineStarts(map, [40, 40])).toBeNull();
    expect(estimateLineStarts(map, [])).toBeNull();
  });
});

describe("phraseSpans", () => {
  const voice = (spans: [number, number][], ms: number) => {
    const voiced = new Uint8Array(ms / 10);
    for (const [a, b] of spans) voiced.fill(1, a / 10, b / 10);
    return { voiced, frameMs: 10 };
  };

  it("splits at pauses and keeps short words with a neighbour", () => {
    const map = voice([[0, 2000], [2400, 2700], [3300, 5400]], 7000);
    const phrases = phraseSpans(map, { startMs: 0, endMs: 7000 });
    expect(phrases).toHaveLength(2);
    expect(phrases[0]!.endMs).toBeGreaterThanOrEqual(2700);
    expect(phrases[0]!.endMs).toBeLessThan(phrases[1]!.startMs);
    expect(phrases[1]!.endMs).toBe(5540);
  });

  it("leaves out the silence after the line", () => {
    const map = voice([[1000, 2500]], 9000);
    expect(phraseSpans(map, { startMs: 900, endMs: 9000 })).toEqual([
      { startMs: 920, endMs: 2640 },
    ]);
  });

  it("ignores clicks", () => {
    expect(speechSpans(voice([[100, 120], [1000, 1500]], 3000))).toHaveLength(1);
  });
});

it("counts digits as spoken words", () => {
  expect(spokenLength("عمري ٢٠ سنة.")).toBe(4 + 3 + 6);
});
