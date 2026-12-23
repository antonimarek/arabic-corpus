"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { HearButton } from "@/components/hear-button";
import {
  buildTiles,
  isBuilt,
  shuffleTiles,
  type StudyCard,
} from "@/lib/study-cards";
import type { StudyStep } from "@/lib/study-queue";
import { lineHref } from "@/lib/text-lines";

const TYPE_LABEL = { word: "Word", phrase: "Phrase", sentence: "Sentence" };

const PROMPT = {
  recall: "What does it mean?",
  build: "Put it in order",
  produce: "Say it in Arabic",
};

function arabicSize(arabic: string): string {
  if (arabic.length <= 14) return "text-[3.25rem] leading-[1.6]";
  if (arabic.length <= 34) return "text-[2.25rem] leading-[1.75]";
  return "text-[1.75rem] leading-[1.85]";
}

export function Arabic({
  children,
  className = "",
}: {
  children: string;
  className?: string;
}) {
  return (
    <p lang="ar" dir="rtl" className={`font-arabic text-balance break-words ${className}`}>
      {children}
    </p>
  );
}

export function StudyCardView({
  step,
  revealed,
  onReveal,
}: {
  step: StudyStep;
  revealed: boolean;
  /** `correct` is only known for the ordering exercise. */
  onReveal: (correct?: boolean) => void;
}) {
  const { card, phase, round } = step;
  // A wrong order, kept on screen next to the right one.
  const [attempt, setAttempt] = useState<string | null>(null);
  const meeting = phase === "meet";
  const showArabic = meeting || revealed || card.mode === "recall";
  const showMeaning = meeting || revealed || card.mode !== "recall";
  const clip = card.audioUrl
    ? { url: card.audioUrl, startMs: card.startMs ?? 0, endMs: card.endMs }
    : null;

  const tag = meeting ? "New" : round > 0 ? "Again" : null;

  return (
    <article className="flex flex-1 flex-col gap-6 motion-safe:animate-[card-in_260ms_cubic-bezier(.2,.8,.3,1)]">
      <p className="flex items-center justify-center gap-2 text-sm text-[var(--ink-muted)]">
        {tag ? (
          <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]">
            {tag}
          </span>
        ) : null}
        {meeting ? TYPE_LABEL[card.type] : PROMPT[card.mode]}
      </p>

      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        {showArabic ? (
          <>
            <Arabic className={`w-full text-[var(--ink)] ${arabicSize(card.arabic)}`}>
              {card.arabic}
            </Arabic>
            <HearButton arabic={card.arabic} clip={clip} />
          </>
        ) : null}
        {showMeaning ? <Meaning card={card} /> : null}
        {!meeting && !revealed && card.mode === "build" ? (
          <TileBoard
            card={card}
            seed={step.id}
            onDone={(correct, order) => {
              if (!correct) setAttempt(order);
              onReveal(correct);
            }}
          />
        ) : null}
        {revealed && attempt ? (
          <div className="flex flex-col items-center text-[var(--grade-again)]">
            <span className="text-sm">Your order</span>
            <Arabic className="text-xl leading-[1.8]">{attempt}</Arabic>
          </div>
        ) : null}
        {meeting || revealed ? <Details card={card} /> : null}
      </div>
    </article>
  );
}

function Meaning({ card }: { card: StudyCard }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-balance text-xl font-medium leading-snug text-[var(--ink)]">
        {card.meaning}
      </p>
      {card.moreMeanings.length > 0 ? (
        <p className="text-[15px] text-[var(--ink-muted)]">
          {card.moreMeanings.slice(0, 3).join(" · ")}
        </p>
      ) : null}
    </div>
  );
}

function Details({ card }: { card: StudyCard }) {
  const glossed = card.words.filter((word) => word.gloss);
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-4 motion-safe:animate-[reveal_200ms_ease-out]">
      {card.forms.map((form) => (
        <p key={form.label} className="flex items-baseline gap-2 text-sm text-[var(--ink-muted)]">
          {form.label}
          <span lang="ar" dir="rtl" className="font-arabic text-2xl text-[var(--ink)]">
            {form.arabic}
          </span>
        </p>
      ))}
      {glossed.length > 0 ? (
        <ul dir="rtl" className="flex flex-wrap justify-center gap-x-5 gap-y-3">
          {glossed.map((word, i) => (
            <li key={i} className="flex max-w-32 flex-col items-center">
              <span lang="ar" className="font-arabic text-xl leading-relaxed">
                {word.surface}
              </span>
              <span dir="ltr" className="text-xs text-[var(--ink-muted)]">
                {word.gloss}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {card.usage ? (
        <div className="w-full rounded-[var(--radius-md)] bg-[var(--surface-hover)] px-4 py-3">
          <Arabic className="text-xl leading-[1.8]">{card.usage.arabic}</Arabic>
          {card.usage.translation ? (
            <p className="text-sm text-[var(--ink-muted)]">{card.usage.translation}</p>
          ) : null}
        </div>
      ) : null}
      {card.textId && card.textTitle ? (
        <Link
          href={
            card.sourceLine != null
              ? lineHref(card.textId, card.sourceLine)
              : `/texts/${card.textId}`
          }
          className="flex min-h-11 items-center text-sm text-[var(--accent)]"
        >
          From {card.textTitle}
        </Link>
      ) : null}
    </div>
  );
}

function TileBoard({
  card,
  seed,
  onDone,
}: {
  card: StudyCard;
  seed: string;
  onDone: (correct: boolean, order: string) => void;
}) {
  const tiles = useMemo(() => buildTiles(card.arabic), [card.arabic]);
  const order = useMemo(() => shuffleTiles(tiles, seed), [tiles, seed]);
  const [placed, setPlaced] = useState<number[]>([]);
  const tileClass =
    "font-arabic min-h-12 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface-raised)] px-4 text-2xl shadow-[0_2px_0_var(--line)] active:translate-y-0.5 active:shadow-none";

  const place = (tile: number) => {
    const next = [...placed, tile];
    setPlaced(next);
    if (next.length === tiles.length) {
      onDone(isBuilt(tiles, next), next.map((i) => tiles[i]).join(" "));
    }
  };

  return (
    <div className="flex w-full max-w-md flex-col gap-6" lang="ar" dir="rtl">
      <div
        aria-label="Your sentence"
        className="flex min-h-32 flex-wrap content-start items-start gap-2 border-y border-[var(--line)] py-3"
      >
        {placed.map((tile, i) => (
          <button
            key={tile}
            type="button"
            className={tileClass}
            onClick={() => setPlaced(placed.filter((_, at) => at !== i))}
          >
            {tiles[tile]}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {order.map((tile) => (
          <button
            key={tile}
            type="button"
            disabled={placed.includes(tile)}
            className={`${tileClass} disabled:opacity-20`}
            onClick={() => place(tile)}
          >
            {tiles[tile]}
          </button>
        ))}
      </div>
    </div>
  );
}
