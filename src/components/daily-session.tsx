"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useMemo, useState } from "react";

import { moreCards } from "@/app/(app)/today/actions";
import { FocusMode } from "@/components/focus-mode";
import { Icon } from "@/components/icons";
import { LoadingStar } from "@/components/loading-star";
import { Arabic, StudyCardView } from "@/components/study-card";
import type { DailySession } from "@/lib/daily-session";
import type { GradeEntry } from "@/lib/grade-outbox";
import type { ReviewGrade, WeekDay } from "@/lib/review";
import type { StudyCard } from "@/lib/study-cards";
import { advance, initialSteps, itemsLeft, type StudyStep } from "@/lib/study-queue";
import { copyTime, rollForward, utcDay } from "@/lib/today-copy";
import type { TodayState } from "@/lib/today-store";
import { gradeOutbox, useOutboxState } from "@/lib/use-grade-outbox";
import { todayStore, useDay, useToday } from "@/lib/use-today";

const GRADES: { id: ReviewGrade; label: string; key: string; color: string }[] = [
  { id: "again", label: "Again", key: "1", color: "var(--grade-again)" },
  { id: "hard", label: "Hard", key: "2", color: "var(--grade-hard)" },
  { id: "good", label: "Good", key: "3", color: "var(--accent)" },
  { id: "easy", label: "Easy", key: "4", color: "var(--grade-easy)" },
];

/** After this many days away, sorting comes before new material. */
const LONG_BREAK_DAYS = 14;
const SECONDS_PER_CARD = 20;
/** How long Start waits for new data when the page is an old copy. */
const START_WAIT_MS = 4000;

type Phase = "start" | "study" | "end";

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

export function DailySessionView({ session }: { session: Promise<DailySession> }) {
  const rendered = use(session);
  const [phase, setPhase] = useState<Phase>("start");
  const [steps, setSteps] = useState<StudyStep[] | null>(null);
  const [seen, setSeen] = useState<Map<string, StudyCard>>(() => new Map());
  const [missed, setMissed] = useState<Map<string, StudyCard>>(() => new Map());
  const [graded, setGraded] = useState<Set<string>>(() => new Set());
  const [revealed, setRevealed] = useState(false);
  const [built, setBuilt] = useState<boolean | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreNote, setMoreNote] = useState<string | null>(null);

  const [waiting, setWaiting] = useState(false);
  const [startedOn, setStartedOn] = useState<string | null>(null);
  // Counts here add this session's cards to what was done before it, so pin
  // the data at Start: an update must not count them twice.
  const [pinned, setPinned] = useState<DailySession | null>(null);

  const { pending } = useOutboxState();
  const { latest, status } = useToday(rendered, phase === "study", pending);
  const day = useDay();
  const initial = useMemo(
    () => pinned ?? (day ? rollForward(latest, day) : latest),
    [pinned, latest, day],
  );

  useEffect(() => {
    // Coming back to a cached copy of this page after studying: get fresh counts.
    const open = gradeOutbox().withoutDone(rendered.cards, rendered.loadedAt);
    if (open.length < rendered.cards.length) void todayStore().update();
    // Only on arrival. During a session the queue below is the truth.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase !== "end") return;
    // "Done for today" is wrong once the app comes back on another day.
    const startOver = () => {
      if (document.visibilityState !== "visible" || startedOn === utcDay()) return;
      setPhase("start");
      setSteps(null);
      setPinned(null);
      setSeen(new Map());
      setMissed(new Map());
      setGraded(new Set());
      setMoreNote(null);
    };
    document.addEventListener("visibilitychange", startOver);
    return () => document.removeEventListener("visibilitychange", startOver);
  }, [phase, startedOn]);

  const current = phase === "study" ? steps?.[0] : undefined;

  const start = useCallback(async () => {
    let from = initial;
    if (!steps && status === "updating") {
      // An old copy has an old queue, and its audio links have run out. Give
      // the new data a moment, but don't make a weak signal block studying.
      setWaiting(true);
      const timeout = new Promise<null>((done) => setTimeout(done, START_WAIT_MS, null));
      from = (await Promise.race([todayStore().update(), timeout])) ?? initial;
      setWaiting(false);
    }
    const queue =
      steps ?? initialSteps(gradeOutbox().withoutDone(from.cards, from.loadedAt));
    setPinned(from);
    setStartedOn(utcDay());
    setSteps(queue);
    setPhase(queue.length > 0 ? "study" : "end");
  }, [initial, steps, status]);

  const finishStep = useCallback(
    (result: "met" | ReviewGrade | "known") => {
      const step = steps?.[0];
      if (!step) return;
      const { card } = step;
      setSeen((map) => new Map(map).set(card.key, card));
      const rest =
        result === "known"
          ? steps.slice(1)
          : advance(steps, result);
      if (result !== "met") {
        gradeOutbox().add({
          id: crypto.randomUUID(),
          type: card.type,
          itemId: card.itemId,
          grade: result satisfies GradeEntry["grade"],
          at: new Date().toISOString(),
        });
        if (!rest.some((s) => s.card.key === card.key)) {
          gradeOutbox().markDone(card.key);
        }
        setGraded((set) => new Set(set).add(card.key));
        if (result === "again") {
          setMissed((map) => new Map(map).set(card.key, card));
        }
      }
      setSteps(rest);
      setRevealed(false);
      setBuilt(null);
      window.scrollTo(0, 0);
      if (rest.length === 0) setPhase("end");
    },
    [steps],
  );

  const loadMore = async () => {
    setLoadingMore(true);
    setMoreNote(null);
    const keys = new Set([...initial.cards.map((c) => c.key), ...seen.keys()]);
    const result = await moreCards([...keys]).catch(() => ({
      error: "offline",
      cards: undefined,
    }));
    setLoadingMore(false);
    if (result.error) {
      setMoreNote("Couldn't load more. Check your connection and try again.");
      return;
    }
    const cards = result.cards ?? [];
    if (cards.length === 0) {
      setMoreNote("Nothing else to add right now.");
      return;
    }
    setSteps(initialSteps(cards));
    setPhase("study");
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target) || !current) return;
      const go = event.key === " " || event.key === "Enter";
      if (current.phase === "meet") {
        if (!go) return;
        event.preventDefault();
        finishStep("met");
      } else if (!revealed) {
        // The ordering exercise uses its own buttons.
        if (!go || current.card.mode === "build") return;
        event.preventDefault();
        setRevealed(true);
      } else {
        const hit = GRADES.find((g) => g.key === event.key);
        if (!hit) return;
        event.preventDefault();
        finishStep(hit.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, finishStep, revealed]);

  if (phase === "study" && current) {
    const left = itemsLeft(steps ?? []);
    return (
      <div className="flex min-h-[calc(100dvh-env(safe-area-inset-top)-2.5rem)] flex-col gap-4 pb-36">
        <FocusMode />
        <h1 className="sr-only">Today</h1>
        <SessionBar
          left={left}
          total={left + graded.size}
          onClose={() => setPhase("start")}
        />
        <StudyCardView
          key={current.id}
          step={current}
          revealed={revealed}
          onReveal={(correct) => {
            setBuilt(correct ?? null);
            setRevealed(true);
          }}
        />
        <ActionBar>
          {current.phase === "meet" ? (
            <div className="grid grid-cols-[auto_1fr] gap-2">
              <button
                type="button"
                onClick={() => finishStep("known")}
                className="min-h-14 rounded-[var(--radius-md)] px-4 text-[15px] font-medium text-[var(--ink-muted)] active:bg-[var(--surface-hover)]"
              >
                I know this
              </button>
              <MainButton onClick={() => finishStep("met")}>Got it</MainButton>
            </div>
          ) : revealed ? (
            <>
              {built != null ? (
                <p
                  role="status"
                  className={`pb-2 text-center text-sm font-semibold ${built ? "text-[var(--grade-easy)]" : "text-[var(--grade-again)]"}`}
                >
                  {built ? "Correct order" : "Not quite"}
                </p>
              ) : null}
              <GradeButtons
                // Intervals were computed before the session: only the first
                // answer still matches them.
                next={current.round === 0 ? current.card.next : null}
                suggested={built === false ? "again" : "good"}
                onGrade={finishStep}
              />
            </>
          ) : current.card.mode === "build" ? (
            <button
              type="button"
              onClick={() => {
                setBuilt(false);
                setRevealed(true);
              }}
              className="min-h-14 w-full rounded-[var(--radius-md)] text-[15px] font-medium text-[var(--ink-muted)] active:bg-[var(--surface-hover)]"
            >
              Show the answer
            </button>
          ) : (
            <MainButton onClick={() => setRevealed(true)}>Show answer</MainButton>
          )}
        </ActionBar>
      </div>
    );
  }

  if (phase === "end") {
    return (
      <EndScreen
        initial={initial}
        done={graded.size}
        missed={[...missed.values()]}
        onMore={loadMore}
        loadingMore={loadingMore}
        moreNote={moreNote}
      />
    );
  }

  return (
    <StartScreen
      initial={initial}
      remaining={steps}
      studiedNow={graded.size}
      status={status}
      live={day != null}
      waiting={waiting}
      onStart={start}
    />
  );
}

function SessionBar({
  left,
  total,
  onClose,
}: {
  left: number;
  total: number;
  onClose: () => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={onClose}
        aria-label="Pause session"
        className="-ml-2.5 flex size-11 items-center justify-center rounded-full text-[var(--ink-muted)] active:bg-[var(--surface-hover)]"
      >
        <Icon name="close" />
      </button>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--line)]" aria-hidden="true">
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300 ease-out"
          style={{ width: `${total ? ((total - left) / total) * 100 : 0}%` }}
        />
      </div>
      <p className="text-sm font-medium tabular-nums text-[var(--ink-muted)]" aria-live="polite">
        {left} left
      </p>
    </div>
  );
}

export function ActionBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 bg-[linear-gradient(to_top,var(--background)_75%,transparent)] px-4 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-8">
      <div className="mx-auto max-w-2xl">{children}</div>
    </div>
  );
}

function MainButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-14 w-full rounded-[var(--radius-md)] bg-[var(--accent)] text-base font-semibold text-[var(--on-accent)] active:scale-[0.99] active:bg-[var(--accent-strong)]"
    >
      {children}
    </button>
  );
}

function GradeButtons({
  next,
  suggested,
  onGrade,
}: {
  next: Record<ReviewGrade, string> | null;
  suggested: ReviewGrade;
  onGrade: (grade: ReviewGrade) => void;
}) {
  return (
    <div className="grid grid-cols-4 gap-2" role="group" aria-label="How well did you know it?">
      {GRADES.map((g) => (
        <button
          key={g.id}
          type="button"
          onClick={() => onGrade(g.id)}
          style={{ "--g": g.color } as React.CSSProperties}
          className={`flex min-h-16 flex-col items-center justify-center rounded-[var(--radius-md)] text-[15px] font-semibold active:scale-95 ${
            g.id === suggested
              ? "bg-[var(--g)] text-[var(--on-accent)]"
              : "bg-[color-mix(in_srgb,var(--g)_12%,var(--surface-raised))] text-[var(--g)]"
          }`}
        >
          {g.label}
          {next ? (
            <span className="text-xs font-normal tabular-nums">{next[g.id]}</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

function StartScreen({
  initial,
  remaining,
  studiedNow,
  status,
  live,
  waiting,
  onStart,
}: {
  initial: DailySession;
  remaining: StudyStep[] | null;
  studiedNow: number;
  status: TodayState["status"];
  /** False on the server, where this phone's finished cards are unknown. */
  live: boolean;
  waiting: boolean;
  onStart: () => void;
}) {
  const { due, fresh } = useMemo(() => {
    const cards = remaining
      ? [...new Map(remaining.map((s) => [s.card.key, s.card])).values()]
      : live
        ? gradeOutbox().withoutDone(initial.cards, initial.loadedAt)
        : initial.cards;
    const newCount = cards.filter((c) => c.kind === "new").length;
    return { due: cards.length - newCount, fresh: newCount };
  }, [initial, remaining, live]);
  const total = due + fresh;
  const paused = remaining != null && studiedNow > 0;
  const longBreak =
    !paused && (initial.idleDays == null || initial.idleDays >= LONG_BREAK_DAYS);
  // New items take two looks: meeting them, then answering.
  const minutes = Math.max(1, Math.round(((due + fresh * 2) * SECONDS_PER_CARD) / 60));
  const canSort = initial.sortable > 0;

  return (
    // The service worker saves this page only if it finds this attribute.
    <div className="flex flex-col gap-4" data-today-ready>
      <h1 className="sr-only">Today</h1>
      <section className="hero flex flex-col items-center gap-6 rounded-[1.75rem] px-6 pb-6 pt-10 text-center">
        {status !== "idle" && remaining == null ? (
          <p
            role="status"
            className="absolute inset-x-0 top-3 flex items-center justify-center gap-2 text-[13px] opacity-80"
          >
            {status === "updating" ? <LoadingStar size={14} /> : null}
            {status === "updating" ? "Updating" : "Couldn't update"} · from{" "}
            {copyTime(initial.loadedAt)}
          </p>
        ) : null}
        <div className="flex flex-col gap-1">
          <Arabic className="text-5xl leading-[1.5]">
            {longBreak ? "أهلا وسهلا" : total > 0 ? "يلّا نبلّش" : "برافو عليك"}
          </Arabic>
          <p className="text-[15px] opacity-85">
            {longBreak
              ? "Welcome back. Start small."
              : total > 0
                ? "Let's get started."
                : "Well done, nothing left for today."}
          </p>
        </div>
        {total > 0 ? (
          <>
            <p className="text-[15px]">
              {[due > 0 ? `${due} to review` : null, fresh > 0 ? `${fresh} new` : null]
                .filter(Boolean)
                .join(", ")}
              <span className="opacity-75"> · about {minutes} min</span>
            </p>
            <button
              type="button"
              onClick={onStart}
              disabled={waiting}
              className="hero-button flex min-h-14 w-full items-center justify-center gap-3 rounded-[var(--radius-md)] text-lg font-semibold active:scale-[0.99]"
            >
              {waiting ? <LoadingStar size={20} /> : null}
              {waiting ? "Getting today's cards" : paused ? "Continue" : "Start"}
            </button>
          </>
        ) : null}
      </section>

      {canSort ? (
        <Link
          href="/today/sort"
          className="ui-row !flex-row items-center justify-between gap-4"
        >
          <span className="flex flex-col gap-0.5">
            <span className="text-base font-semibold text-[var(--ink)]">
              Sort what you still know
            </span>
            <span className="text-sm text-[var(--ink-muted)]">
              {initial.sortable} words and phrases, one tap each. Known ones skip
              the queue.
            </span>
          </span>
          <Icon name="chevron" className="size-5 shrink-0 text-[var(--ink-muted)]" />
        </Link>
      ) : null}

      <section className="ui-panel flex flex-col gap-5 p-4">
        <WeekStrip
          week={initial.week}
          today={initial.doneToday + studiedNow}
          streak={initial.streak}
        />
        <ProgressBar {...initial.progress} />
      </section>

      {initial.untranslated > 0 ? (
        <p className="px-1 text-sm text-[var(--ink-muted)]">
          {initial.untranslated === 1
            ? "1 sentence is left out because it has"
            : `${initial.untranslated} sentences are left out because they have`}{" "}
          no translation yet.
        </p>
      ) : null}
      <MoreToDo />
    </div>
  );
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function WeekStrip({
  week,
  today,
  streak,
}: {
  week: WeekDay[];
  today: number;
  streak: number;
}) {
  const counts = week.map((day, i) =>
    i === week.length - 1 ? Math.max(day.count, today) : day.count,
  );
  const active = counts.filter((count) => count > 0).length;
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-baseline justify-between text-sm text-[var(--ink-muted)]">
        <span className="font-medium text-[var(--ink)]">
          {active === 0 ? "No study days this week yet" : `${active} of the last 7 days`}
        </span>
        {streak > 1 ? <span>{streak} in a row</span> : null}
      </p>
      <ol className="grid grid-cols-7 gap-1">
        {week.map(({ day }, i) => {
          const on = counts[i]! > 0;
          const isToday = i === week.length - 1;
          return (
            <li key={day} className="flex flex-col items-center gap-1.5 text-xs text-[var(--ink-muted)]">
              <span
                className={`flex size-9 items-center justify-center rounded-full ${
                  on
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : isToday
                      ? "border-2 border-dashed border-[var(--accent)]"
                      : "bg-[var(--surface-hover)]"
                }`}
              >
                {on ? <Icon name="check" className="size-4" /> : null}
                <span className="sr-only">{on ? "studied" : "not studied"}</span>
              </span>
              <span className={isToday ? "font-semibold text-[var(--ink)]" : ""}>
                {WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function ProgressBar({ solid, learning, unseen }: DailySession["progress"]) {
  const total = solid + learning + unseen;
  if (total === 0) return null;
  const parts = [
    { label: "solid", count: solid, color: "var(--accent)" },
    {
      label: "learning",
      count: learning,
      color: "color-mix(in srgb, var(--accent) 45%, var(--surface-raised))",
    },
    { label: "not started", count: unseen, color: "var(--line)" },
  ];
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {parts
          .filter((part) => part.count > 0)
          .map((part) => (
            <span
              key={part.label}
              className="min-w-1.5"
              style={{ flexGrow: part.count, background: part.color }}
            />
          ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--ink-muted)]">
        {parts.map((part) => (
          <li key={part.label} className="flex items-center gap-1.5">
            <span
              className="size-2.5 rounded-full"
              style={{ background: part.color }}
              aria-hidden="true"
            />
            <span className="font-medium tabular-nums text-[var(--ink)]">{part.count}</span>
            {part.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function MoreToDo() {
  return (
    <nav aria-label="Other practice" className="grid grid-cols-2 gap-3">
      <Link href="/shadow" className="ui-row col-span-2">
        <span className="text-[15px] font-semibold">Shadowing</span>
        <span className="text-sm text-[var(--ink-muted)]">
          Hear a native speaker, say it back
        </span>
      </Link>
      <Link href="/today?mode=text" className="ui-row">
        <span className="text-[15px] font-semibold">Listen and read</span>
        <span className="text-sm text-[var(--ink-muted)]">One recorded text</span>
      </Link>
      <Link href="/today?mode=fluency" className="ui-row">
        <span className="text-[15px] font-semibold">Replay</span>
        <span className="text-sm text-[var(--ink-muted)]">A text you finished</span>
      </Link>
    </nav>
  );
}

function EndScreen({
  initial,
  done,
  missed,
  onMore,
  loadingMore,
  moreNote,
}: {
  initial: DailySession;
  done: number;
  missed: StudyCard[];
  onMore: () => void;
  loadingMore: boolean;
  moreNote: string | null;
}) {
  const total = initial.doneToday + done;
  const streak =
    initial.week.at(-1)?.count || done === 0 ? initial.streak : initial.streak + 1;
  return (
    <div className="flex flex-col gap-4">
      <section className="hero flex flex-col items-center gap-2 rounded-[1.75rem] px-6 py-10 text-center">
        <Arabic className="text-5xl leading-[1.5]">برافو عليك</Arabic>
        <h1 className="text-lg font-semibold">
          {total > 0 ? `Done for today: ${total} ${total === 1 ? "card" : "cards"}` : "Nothing due today"}
        </h1>
      </section>
      <section className="ui-panel p-4">
        <WeekStrip week={initial.week} today={total} streak={streak} />
      </section>
      {missed.length > 0 ? (
        <section className="ui-panel flex flex-col gap-1 p-4">
          <h2 className="text-sm font-medium text-[var(--ink)]">Tricky today</h2>
          <ul className="divide-y divide-[var(--line)]">
            {missed.map((card) => (
              <li key={card.key} className="flex items-center justify-between gap-4 py-2.5">
                <span className="text-sm text-[var(--ink-muted)]">{card.meaning}</span>
                <span lang="ar" dir="rtl" className="font-arabic text-xl">
                  {card.arabic}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <button
        type="button"
        onClick={onMore}
        disabled={loadingMore}
        className="flex min-h-14 items-center justify-center gap-3 rounded-[var(--radius-md)] bg-[var(--accent-soft)] text-base font-semibold text-[var(--accent)] active:scale-[0.99]"
      >
        {loadingMore ? <LoadingStar size={20} /> : null}
        {loadingMore ? "Loading…" : "5 more"}
      </button>
      {moreNote ? (
        <p role="status" className="text-center text-sm text-[var(--ink-muted)]">
          {moreNote}
        </p>
      ) : null}
      <MoreToDo />
    </div>
  );
}

/** Shown in the shell while grades wait to be sent. */
export function OutboxNotice() {
  const { pending, problem } = useOutboxState();
  if (!problem || pending === 0) return null;
  return (
    <p role="status" className="mb-4 rounded-[var(--radius-md)] bg-[var(--surface-hover)] px-4 py-3 text-sm text-[var(--ink-muted)]">
      {pending === 1 ? "1 answer is" : `${pending} answers are`} saved on this phone
      and will be sent when you&apos;re back online.
    </p>
  );
}

export function DailySessionSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="hero flex h-72 items-center justify-center rounded-[1.75rem] [--star-letter:var(--hero)]">
        <span className="sr-only">Loading…</span>
        <LoadingStar size={96} />
      </div>
      <div className="h-20 rounded-[var(--radius-md)] bg-[var(--line)] opacity-50" />
      <div className="h-40 rounded-[var(--radius-md)] bg-[var(--line)] opacity-40" />
    </div>
  );
}
