import type { DailySession } from "@/lib/daily-session";

export const BUILD = process.env.NEXT_PUBLIC_APP_BUILT_AT ?? "";
export type TodayAnswer = { build: string; session: DailySession };

export type TodayState = {
  status: "idle" | "updating" | "failed";
  /** Newer than what the page was rendered with, once an update came in. */
  session: DailySession | null;
  /** The server runs a newer version of the app than this page. */
  outdated: boolean;
};
export const IDLE_TODAY: TodayState = { status: "idle", session: null, outdated: false };

const TIMEOUT_MS = 20_000;

/** Fetches Today's data for a page that opened from an older copy. */
export class TodayStore {
  private state = IDLE_TODAY;
  private listeners = new Set<() => void>();
  private running: Promise<DailySession | null> | null = null;

  constructor(
    private fetcher: typeof fetch,
    private onSignedOut: () => void,
    private build = BUILD,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  snapshot = () => this.state;

  private set(change: Partial<TodayState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  /** The new data, or null if it could not be fetched. One request at a time. */
  update(): Promise<DailySession | null> {
    this.running ??= this.load().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async load(): Promise<DailySession | null> {
    this.set({ status: "updating" });
    try {
      const response = await this.fetcher("/today/session", {
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.redirected) {
        this.onSignedOut();
        throw new Error("Signed out.");
      }
      if (!response.ok) throw new Error(`Today answered ${response.status}.`);
      const { build, session } = (await response.json()) as TodayAnswer;
      this.set({ status: "idle", session, outdated: build !== this.build });
      return session;
    } catch {
      this.set({ status: "failed" });
      return null;
    }
  }
}
