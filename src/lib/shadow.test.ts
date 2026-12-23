import { expect, it } from "vitest";

import { shadowLines } from "@/lib/shadow";

it("reads speakers and meanings, keeping line numbers", () => {
  const lines = shadowLines("راني: مرحبا\n\nنور: أهلين", "Rani: Hello\n\nNour: Hi");
  expect(lines).toEqual([
    { number: 1, arabic: "مرحبا", meaning: "Hello", speaker: "Rani", dialect: "Lebanese" },
    { number: 3, arabic: "أهلين", meaning: "Hi", speaker: "Nour", dialect: "Syrian" },
  ]);
});

it("accepts the names as the PDF import scrambled them", () => {
  expect(shadowLines("عالء الدين: ايه", null)[0]).toMatchObject({
    speaker: "Aladdin",
    meaning: null,
  });
});

it("drops meanings that don't line up", () => {
  expect(shadowLines("سطر\nسطر", "one")[0]!.meaning).toBeNull();
});
