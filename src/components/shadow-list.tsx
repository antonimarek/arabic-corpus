"use client";

import Link from "next/link";

import { Icon } from "@/components/icons";
import { formatPlaybackClock } from "@/lib/audio";
import { useShadowPrefs } from "@/lib/shadow-prefs";

type Row = { id: string; title: string; durationMs: number | null };

export function ShadowList({ texts }: { texts: Row[] }) {
  const { finished } = useShadowPrefs();
  const next = texts.find((text) => !finished[text.id]) ?? texts[0];
  const done = texts.filter((text) => finished[text.id]).length;

  if (!next) {
    return (
      <section className="flex flex-col gap-3">
        <h1 className="text-2xl font-medium tracking-tight">Shadowing</h1>
        <p className="text-[var(--ink-muted)]">
          No short recordings yet. Add audio to a text first.
        </p>
      </section>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <section className="hero flex flex-col items-center gap-5 rounded-[1.75rem] px-6 pb-6 pt-9 text-center">
        <div className="flex flex-col gap-1">
          <p lang="ar" dir="rtl" className="font-arabic text-5xl leading-[1.5]">
            اسمع وعيد
          </p>
          <h1 className="text-[15px] opacity-85">Shadowing: listen and repeat</h1>
        </div>
        <Link
          href={`/shadow/${next.id}`}
          className="hero-button flex min-h-14 w-full items-center justify-center rounded-[var(--radius-md)] px-4 text-base font-semibold active:scale-[0.99]"
        >
          {next.title}
        </Link>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="flex justify-between px-1 text-sm text-[var(--ink-muted)]">
          <span>All recordings</span>
          <span className="tabular-nums">
            {done} of {texts.length} done
          </span>
        </h2>
        <ul className="ui-panel divide-y divide-[var(--line)]">
          {texts.map((text) => (
            <li key={text.id}>
              <Link
                href={`/shadow/${text.id}`}
                className="flex min-h-14 items-center gap-3 px-4 py-2 active:bg-[var(--surface-hover)]"
              >
                <span className="flex-1 text-[15px]">{text.title}</span>
                {finished[text.id] ? (
                  <span className="text-[var(--accent)]">
                    <Icon name="check" className="size-5" />
                    <span className="sr-only">Done</span>
                  </span>
                ) : null}
                <span className="text-sm tabular-nums text-[var(--ink-muted)]">
                  {formatPlaybackClock(text.durationMs ?? 0)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
