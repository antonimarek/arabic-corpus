import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { GET } from "./route";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://db.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "key");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("queries the database and says only that it answered", async () => {
  const fetch = vi.fn(async () => Response.json([{ id: "secret" }]));
  vi.stubGlobal("fetch", fetch);
  const response = await GET();
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(await response.json()).toEqual({ ok: true });
});

it("reports a failure, so it shows up in the cron log", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ message: "down" }, { status: 400 })),
  );
  expect((await GET()).status).toBe(500);
});
