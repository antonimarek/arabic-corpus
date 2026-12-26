import { describe, expect, it, vi } from "vitest";

import type { DailySession } from "@/lib/daily-session";
import { copyTime, isStale, rollForward } from "@/lib/today-copy";
import { TodayStore } from "@/lib/today-store";

const at = (iso: string) => Date.parse(iso);
const session = (counts: number[], streak: number): DailySession => ({
  cards: [],
  loadedAt: at("2026-12-20T18:00:00Z"),
  doneToday: counts.at(-1)!,
  streak,
  week: counts.map((count, i) => ({ day: `2026-12-${14 + i}`, count })),
  idleDays: 0,
  progress: { solid: 0, learning: 0, unseen: 0 },
  sortable: 0,
  untranslated: 0,
});

describe("rollForward", () => {
  it("leaves today's copy alone", () => {
    const copy = session([0, 0, 0, 0, 0, 3, 4], 2);
    expect(rollForward(copy, "2026-12-20")).toBe(copy);
  });

  it("moves the week and keeps a streak that ran until yesterday", () => {
    const next = rollForward(session([1, 0, 0, 0, 0, 3, 4], 2), "2026-12-21");
    expect(next.week.map((d) => d.count)).toEqual([0, 0, 0, 0, 3, 4, 0]);
    expect(next.week.at(-1)!.day).toBe("2026-12-21");
    expect(next).toMatchObject({ doneToday: 0, streak: 2, idleDays: 1 });
  });

  it("drops a streak that has been broken since", () => {
    expect(rollForward(session([0, 0, 0, 0, 0, 3, 0], 1), "2026-12-21").streak).toBe(0);
    expect(rollForward(session([0, 0, 0, 0, 0, 3, 4], 2), "2026-12-22").streak).toBe(0);
    expect(
      rollForward(session([1, 1, 1, 1, 1, 1, 1], 7), "2027-01-20").week.every((d) => !d.count),
    ).toBe(true);
  });
});

describe("isStale", () => {
  it("is stale after five minutes or on a new day", () => {
    const loaded = at("2026-12-20T23:58:00Z");
    expect(isStale(loaded, loaded + 60_000)).toBe(false);
    expect(isStale(loaded, loaded + 3 * 60_000)).toBe(true);
    expect(isStale(at("2026-12-20T10:00:00Z"), at("2026-12-20T10:06:00Z"))).toBe(true);
  });
});

it("names the day of an older copy", () => {
  const local = (d: number, h: number) => new Date(2026, 11, d, h, 12).getTime();
  expect(copyTime(local(20, 8), local(20, 9))).toBe("08:12");
  expect(copyTime(local(20, 8), local(21, 9))).toBe("Sun 08:12");
  expect(copyTime(local(2, 8), local(21, 9))).toBe("2 Dec");
});

describe("TodayStore", () => {
  const data = session([0, 0, 0, 0, 0, 0, 0], 0);
  const answer = (build: string) => Response.json({ build, session: data });

  it("fetches once for calls at the same time and spots a new version", async () => {
    const fetcher = vi.fn(async () => answer("new"));
    const store = new TodayStore(fetcher, vi.fn(), "old");
    const both = await Promise.all([store.update(), store.update()]);
    expect(both).toEqual([data, data]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(store.snapshot()).toEqual({ status: "idle", session: data, outdated: true });
  });

  it("reports a failure and can try again", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(new Response("", { status: 500 }))
      .mockResolvedValueOnce(answer("v"));
    const store = new TodayStore(fetcher, vi.fn(), "v");
    expect(await store.update()).toBeNull();
    expect(await store.update()).toBeNull();
    expect(store.snapshot().status).toBe("failed");
    expect(await store.update()).toEqual(data);
    expect(store.snapshot()).toMatchObject({ status: "idle", outdated: false });
  });

  it("goes to sign in when the session has expired", async () => {
    const signedOut = vi.fn();
    const response = new Response("<html>");
    Object.defineProperty(response, "redirected", { value: true });
    const store = new TodayStore(async () => response, signedOut, "v");
    expect(await store.update()).toBeNull();
    expect(signedOut).toHaveBeenCalledOnce();
  });
});
