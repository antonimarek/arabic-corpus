import type { DailySession } from "@/lib/daily-session";

const DAY_MS = 86_400_000;
export const STALE_MS = 5 * 60_000;

/** Study days are counted in UTC, as on the server. */
export function utcDay(at = Date.now()): string {
  return new Date(at).toISOString().slice(0, 10);
}

/** Old enough to fetch again when the app comes back to the screen. */
export function isStale(loadedAt: number, now = Date.now()): boolean {
  return now - loadedAt > STALE_MS || utcDay(loadedAt) !== utcDay(now);
}

/**
 * Show an older copy as of `today`. Without this the week strip and the
 * streak would present the day the copy was made as today.
 */
export function rollForward(session: DailySession, today: string): DailySession {
  const last = session.week.at(-1)?.day;
  if (!last || last >= today) return session;
  const end = Date.parse(`${today}T00:00:00Z`);
  const counts = new Map(session.week.map(({ day, count }) => [day, count]));
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = utcDay(end - (6 - i) * DAY_MS);
    return { day, count: counts.get(day) ?? 0 };
  });
  const gap = Math.round((end - Date.parse(`${last}T00:00:00Z`)) / DAY_MS);
  return {
    ...session,
    week,
    doneToday: 0,
    streak: week.at(-2)!.count > 0 ? session.streak : 0,
    idleDays: session.idleDays == null ? null : session.idleDays + gap,
  };
}

/** "08:12", "Thu 08:12" on another day, "12 Dec" when a week or more old. */
export function copyTime(loadedAt: number, now = Date.now(), locale = "en-GB"): string {
  const at = new Date(loadedAt);
  const time = at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (at.toDateString() === new Date(now).toDateString()) return time;
  if (now - loadedAt < 6 * DAY_MS) {
    return `${at.toLocaleDateString(locale, { weekday: "short" })} ${time}`;
  }
  return at.toLocaleDateString(locale, { day: "numeric", month: "short" });
}
