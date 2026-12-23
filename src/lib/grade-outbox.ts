import type { ReviewGrade } from "@/lib/review";
import type { StudyItemType } from "@/lib/study-cards";

/**
 * Every grade goes through a persistent outbox: written to localStorage
 * first, then sent. Losing signal or closing the app mid-session loses
 * nothing; the rest is sent the next time the app is open and online.
 */
export type GradeEntry = {
  /** Becomes the review_log id, so a resend is recognised and skipped. */
  id: string;
  type: StudyItemType;
  itemId: string;
  /** "known" / "unsure" come from sorting, the rest are FSRS grades. */
  grade: ReviewGrade | "known" | "unsure";
  at: string;
};

const OUTBOX_KEY = "corpus:grade-outbox";
const DONE_KEY = "corpus:graded";
const DONE_TTL_MS = 2 * 86_400_000;
const RETRY_MS = 15_000;

type Send = (entry: GradeEntry) => Promise<{ error?: string }>;
type Store = Pick<Storage, "getItem" | "setItem">;

export type OutboxState = { pending: number; problem: string | null };
export const IDLE_OUTBOX: OutboxState = { pending: 0, problem: null };

function read<T>(store: Store, key: string, fallback: T): T {
  try {
    return (JSON.parse(store.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

export class GradeOutbox {
  private state: OutboxState = IDLE_OUTBOX;
  private listeners = new Set<() => void>();
  private sending = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private store: Store,
    private send: Send,
  ) {
    this.update(null);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  snapshot = () => this.state;

  private entries(): GradeEntry[] {
    return read<GradeEntry[]>(this.store, OUTBOX_KEY, []);
  }

  private update(problem: string | null) {
    const pending = this.entries().length;
    if (pending === this.state.pending && problem === this.state.problem) return;
    this.state = { pending, problem };
    for (const listener of this.listeners) listener();
  }

  add(entry: GradeEntry) {
    this.store.setItem(OUTBOX_KEY, JSON.stringify([...this.entries(), entry]));
    this.update(this.state.problem);
    void this.flush();
  }

  /** Send in order, one at a time: a second grade builds on the first. */
  async flush(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    let problem: string | null = null;
    try {
      for (let next = this.entries()[0]; next; next = this.entries()[0]) {
        const sent = next;
        const result = await this.send(sent);
        if (result.error) throw new Error(result.error);
        this.store.setItem(
          OUTBOX_KEY,
          JSON.stringify(this.entries().filter((e) => e.id !== sent.id)),
        );
        this.update(null);
      }
    } catch (error) {
      problem = error instanceof Error ? error.message : "Not saved yet.";
      this.timer = setTimeout(() => void this.flush(), RETRY_MS);
    } finally {
      this.sending = false;
      this.update(problem);
    }
  }

  /** Remember that an item is finished, for screens built from older data. */
  markDone(key: string, now = Date.now()) {
    const done = read<Record<string, number>>(this.store, DONE_KEY, {});
    const recent = Object.entries(done).filter(([, at]) => now - at < DONE_TTL_MS);
    this.store.setItem(
      DONE_KEY,
      JSON.stringify({ ...Object.fromEntries(recent), [key]: now }),
    );
  }

  /**
   * Drop cards finished after the queue was built. Matters when the app opens
   * from the offline copy of Today, or before the outbox has been sent.
   */
  withoutDone<T extends { key: string }>(cards: T[], loadedAt: number): T[] {
    const done = read<Record<string, number>>(this.store, DONE_KEY, {});
    const unsent = new Set(this.entries().map((e) => `${e.type}:${e.itemId}`));
    return cards.filter(
      (card) => !(done[card.key]! > loadedAt) && !unsent.has(card.key),
    );
  }
}
