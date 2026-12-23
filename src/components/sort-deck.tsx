"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { ActionBar } from "@/components/daily-session";
import { FocusMode } from "@/components/focus-mode";
import { Icon } from "@/components/icons";
import { Arabic } from "@/components/study-card";
import type { SortItem } from "@/lib/daily-session";
import { gradeOutbox } from "@/lib/use-grade-outbox";

/**
 * A quick pass over everything never reviewed. "Know it" schedules a check in
 * 2-5 weeks, "Learn it" puts the item at the front of the new-card queue.
 */
export function SortDeck({ items }: { items: SortItem[] }) {
  const router = useRouter();
  // Saving a grade revalidates routes; keep the deck we started with.
  const [deck] = useState(items);
  const [answers, setAnswers] = useState<("known" | "unsure")[]>([]);
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const left = new Set(gradeOutbox().withoutDone(deck, 0).map((i) => i.key));
    // Items sorted moments ago can still be in the server's copy of the deck.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSkipped(new Set(deck.filter((i) => !left.has(i.key)).map((i) => i.key)));
  }, [deck]);

  const queue = useMemo(
    () => deck.filter((item) => !skipped.has(item.key)),
    [deck, skipped],
  );
  const item = queue[answers.length];
  const known = answers.filter((answer) => answer === "known").length;

  const leave = () => {
    router.push("/today");
    // Today may be cached from before the sorting.
    router.refresh();
  };

  const answer = (grade: "known" | "unsure") => {
    if (!item) return;
    gradeOutbox().add({
      id: crypto.randomUUID(),
      type: item.type,
      itemId: item.itemId,
      grade,
      at: new Date().toISOString(),
    });
    gradeOutbox().markDone(item.key);
    setAnswers((list) => [...list, grade]);
    setRevealed(false);
  };

  return (
    <div className="flex min-h-[calc(100dvh-env(safe-area-inset-top)-2.5rem)] flex-col gap-4 pb-36">
      <FocusMode />
      <h1 className="sr-only">Sort what you still know</h1>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={leave}
          aria-label="Stop sorting"
          className="-ml-2.5 flex size-11 items-center justify-center rounded-full text-[var(--ink-muted)] active:bg-[var(--surface-hover)]"
        >
          <Icon name="close" />
        </button>
        <p className="text-sm tabular-nums text-[var(--ink-muted)]" aria-live="polite">
          <span className="font-semibold text-[var(--accent)]">{known} known</span>
          {" · "}
          {answers.length - known} to learn
        </p>
        <p className="text-sm tabular-nums text-[var(--ink-muted)]">
          {queue.length - answers.length} left
        </p>
      </div>

      {item ? (
        <>
          <button
            key={item.key}
            type="button"
            onClick={() => setRevealed(true)}
            className="flex flex-1 flex-col items-center justify-center gap-6 text-center motion-safe:animate-[card-in_200ms_cubic-bezier(.2,.8,.3,1)]"
          >
            <Arabic
              className={`w-full ${item.arabic.length <= 14 ? "text-[3.5rem]" : "text-[2.25rem]"} leading-[1.7]`}
            >
              {item.arabic}
            </Arabic>
            <span
              className={`min-h-14 text-lg ${revealed ? "font-medium text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}
            >
              {revealed ? item.meaning : "Tap to check the meaning"}
            </span>
          </button>
          <ActionBar>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => answer("unsure")}
                className="min-h-16 rounded-[var(--radius-md)] bg-[color-mix(in_srgb,var(--grade-hard)_14%,var(--surface-raised))] text-base font-semibold text-[var(--grade-hard)] active:scale-[0.98]"
              >
                Learn it
              </button>
              <button
                type="button"
                onClick={() => answer("known")}
                className="min-h-16 rounded-[var(--radius-md)] bg-[var(--accent)] text-base font-semibold text-[var(--on-accent)] active:scale-[0.98]"
              >
                Know it
              </button>
            </div>
          </ActionBar>
        </>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
          <Arabic className="text-5xl leading-[1.5] text-[var(--accent)]">خلصنا</Arabic>
          <p className="text-[var(--ink-muted)]">Everything is sorted.</p>
          <button type="button" onClick={leave} className="ui-btn-primary min-h-12 px-6">
            Back to today
          </button>
        </div>
      )}
    </div>
  );
}
