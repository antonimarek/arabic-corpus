"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { markStudyDay } from "@/app/(app)/shadow/actions";
import { saveTextLineStarts } from "@/app/(app)/texts/audio-actions";
import { LoadingLine } from "@/components/loading-star";
import { ActionBar } from "@/components/daily-session";
import { FocusMode } from "@/components/focus-mode";
import { Icon } from "@/components/icons";
import { Arabic } from "@/components/study-card";
import { linePlaybackWindow } from "@/lib/audio";
import type { ShadowText } from "@/lib/shadow";
import {
  openMicrophone,
  playSpan,
  playTake,
  recordTake,
  sleep,
  voiceMapOf,
} from "@/lib/shadow-audio";
import { setShadowPrefs, useShadowPrefs } from "@/lib/shadow-prefs";
import {
  QUESTION_MS,
  estimateLineStarts,
  phraseSpans,
  spokenLength,
  type Span,
  type VoiceMap,
} from "@/lib/shadow-timing";

/** Learners need longer than the speaker, plus a moment to react. */
const TURN_FACTOR = 1.4;
const TURN_EXTRA_MS = 700;
const NUDGE_MS = 250;
/** Beyond this the pauses and the text disagree, so ask for a check. */
const SHAKY_MS = 4000;
const RATES = [1, 0.9, 0.75];
const DIALECTS = ["all", "Syrian", "Lebanese"] as const;

type Phase = {
  kind: "listen" | "speak" | "take" | "along";
  ms: number;
  part: number;
  parts: number;
};
type Loaded = { url: string; map: VoiceMap | null };

const PHASE_LABEL = {
  listen: "Listen",
  speak: "Your turn",
  take: "This was you",
  along: "Speak along",
} as const;

export function ShadowPlayer({ text }: { text: ShadowText }) {
  const router = useRouter();
  const prefs = useShadowPrefs();
  const audioRef = useRef<HTMLAudioElement>(null);
  const takeRef = useRef<HTMLAudioElement>(null);
  const runRef = useRef<AbortController | null>(null);
  const micRef = useRef<MediaStream | null>(null);
  const studiedRef = useRef<string | null>(null);

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Null until the user corrects a start; then every start is stored.
  const [edited, setEdited] = useState<(number | null)[] | null>(null);
  const [position, setPosition] = useState(0);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [running, setRunning] = useState(false);
  const [recording, setRecording] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [done, setDone] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const gone = new AbortController();
    let url: string | null = null;
    void (async () => {
      try {
        const response = await fetch(text.audioUrl, { signal: gone.signal });
        if (!response.ok) throw new Error("audio");
        const file = await response.blob();
        const map = await voiceMapOf(file).catch(() => null);
        if (gone.signal.aborted) return;
        url = URL.createObjectURL(file);
        setLoaded({ url, map });
      } catch {
        if (!gone.signal.aborted) setFailed(true);
      }
    })();
    return () => {
      gone.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [attempt, text.audioUrl]);

  const timing = useMemo(() => {
    if (!loaded) return null;
    const saved = edited ?? text.lineStarts;
    if (text.lines.every((line) => saved[line.number - 1] != null)) {
      return { starts: saved, shaky: false };
    }
    const guess = loaded.map
      ? estimateLineStarts(
          loaded.map,
          text.lines.map((line) => spokenLength(line.arabic)),
          text.hasIntro ? QUESTION_MS : undefined,
        )
      : null;
    if (!guess) return { starts: saved, shaky: true };
    const starts: (number | null)[] = [];
    text.lines.forEach((line, i) => {
      while (starts.length < line.number - 1) starts.push(null);
      starts.push(saved[line.number - 1] ?? guess.starts[i]!);
    });
    return { starts, shaky: guess.worstErrorMs > SHAKY_MS };
  }, [edited, loaded, text]);

  const lines = useMemo(
    () =>
      text.lines.filter(
        (line) => prefs.dialect === "all" || !line.dialect || line.dialect === prefs.dialect,
      ),
    [prefs.dialect, text.lines],
  );
  const line = lines[position];

  const spansOf = useCallback(
    (index: number): { whole: Span; phrases: Span[] } | null => {
      const target = lines[index];
      if (!target || !timing || !loaded) return null;
      const window = linePlaybackWindow(timing.starts, target.number, text.durationMs);
      if (!window) return null;
      if (!loaded.map) return { whole: window, phrases: [window] };
      const phrases = phraseSpans(loaded.map, window);
      if (phrases.length === 0) return { whole: window, phrases: [window] };
      return {
        whole: { startMs: window.startMs, endMs: phrases.at(-1)!.endMs },
        phrases,
      };
    },
    [lines, loaded, text.durationMs, timing],
  );

  const stop = useCallback(() => {
    runRef.current?.abort();
    runRef.current = null;
    setRunning(false);
    setPhase(null);
  }, []);

  const closeMic = useCallback(() => {
    micRef.current?.getTracks().forEach((track) => track.stop());
    micRef.current = null;
    setRecording(false);
  }, []);

  useEffect(
    () => () => {
      runRef.current?.abort();
      micRef.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  // Hands-free practice: keep the phone awake while it runs.
  useEffect(() => {
    if (!running || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    navigator.wakeLock
      .request("screen")
      .then((sentinel) => {
        if (over) void sentinel.release();
        else lock = sentinel;
      })
      .catch(() => undefined);
    return () => {
      over = true;
      void lock?.release();
    };
  }, [running]);

  /** One full line makes it a study day. If saving fails, the next line retries. */
  const countToday = () => {
    const today = new Date().toISOString().slice(0, 10);
    if (studiedRef.current === today) return;
    studiedRef.current = today;
    const retry = () => {
      studiedRef.current = null;
    };
    markStudyDay().then(({ error }) => {
      if (error) retry();
    }, retry);
  };

  const practise = async (from: number) => {
    const el = audioRef.current;
    if (!el || !loaded) return;
    runRef.current?.abort();
    const run = new AbortController();
    runRef.current = run;
    const { signal } = run;
    const { mode, rate } = prefs;
    setPosition(from);
    setRunning(true);
    setNotice(null);
    el.playbackRate = rate;

    const show = (kind: Phase["kind"], ms: number, part: number, parts: number) =>
      setPhase({ kind, ms, part, parts });

    try {
      for (let index = from; index < lines.length; index += 1) {
        const spans = spansOf(index);
        if (!spans) continue;
        setPosition(index);
        const { whole, phrases } = spans;
        if (mode === "along") {
          for (let round = 0; round < 2; round += 1) {
            show("along", (whole.endMs - whole.startMs) / rate, round, 2);
            await playSpan(el, whole, signal);
            await sleep(600, signal);
          }
          countToday();
          continue;
        }
        // Piece by piece, then the line in one go.
        const steps = phrases.length > 1 ? [...phrases, whole] : [whole];
        for (const [part, span] of steps.entries()) {
          const ms = (span.endMs - span.startMs) / rate;
          show("listen", ms, part, steps.length);
          await playSpan(el, span, signal);
          const turn = ms * TURN_FACTOR + TURN_EXTRA_MS;
          show("speak", turn, part, steps.length);
          if (micRef.current && takeRef.current) {
            const take = await recordTake(micRef.current, turn, signal);
            show("take", turn, part, steps.length);
            await playTake(takeRef.current, take, signal);
            await sleep(300, signal);
          } else {
            await sleep(turn, signal);
          }
        }
        countToday();
      }
      stop();
      closeMic();
      setShadowPrefs({
        finished: {
          ...prefs.finished,
          [text.id]: new Date().toISOString().slice(0, 10),
        },
      });
      setDone(true);
    } catch {
      if (signal.aborted) return;
      stop();
      setNotice("Playback stopped. Tap play to go on.");
    }
  };

  const goTo = (index: number) => {
    const next = Math.min(Math.max(index, 0), lines.length - 1);
    if (running) void practise(next);
    else setPosition(next);
  };

  const toggleMic = async () => {
    stop();
    if (micRef.current) return closeMic();
    try {
      micRef.current = await openMicrophone();
      setRecording(true);
      setNotice(null);
    } catch {
      setNotice("No microphone access. Allow it in the iPhone settings for Safari.");
    }
  };

  const nudge = (ms: number) => {
    if (!timing || !line) return;
    stop();
    const starts = text.lines.reduce<(number | null)[]>((list, item) => {
      while (list.length < item.number) list.push(null);
      list[item.number - 1] = timing.starts[item.number - 1] ?? null;
      return list;
    }, []);
    const before = starts.slice(0, line.number - 1).findLast((start) => start != null) ?? 0;
    const after = starts.slice(line.number).find((start) => start != null) ?? text.durationMs;
    const wanted = Math.round((starts[line.number - 1] ?? 0) + ms);
    starts[line.number - 1] = Math.max(before, Math.min(wanted, (after ?? wanted + 500) - 500));
    setEdited(starts);
    void saveTextLineStarts(text.id, starts)
      .then(({ error }) => setNotice(error ? `Not saved: ${error}` : null))
      .catch(() => setNotice("Not saved. Check your connection."));
    // Play the beginning, so the change can be judged by ear.
    const el = audioRef.current;
    if (!el) return;
    const run = new AbortController();
    runRef.current = run;
    const startMs = starts[line.number - 1]!;
    void playSpan(el, { startMs, endMs: startMs + 2000 }, run.signal).catch(() => undefined);
  };

  if (done) {
    return (
      <div className="flex flex-col gap-4">
        <section className="hero flex flex-col items-center gap-2 rounded-[1.75rem] px-6 py-10 text-center">
          <Arabic className="text-5xl leading-[1.5]">برافو عليك</Arabic>
          <h1 className="text-lg font-semibold">
            Finished: {text.title}
          </h1>
        </section>
        {prefs.mode === "repeat" ? (
          <button
            type="button"
            onClick={() => {
              setShadowPrefs({ mode: "along" });
              setPosition(0);
              setDone(false);
            }}
            className="min-h-14 rounded-[var(--radius-md)] bg-[var(--accent)] text-base font-semibold text-[var(--on-accent)] active:scale-[0.99]"
          >
            Now speak along with it
          </button>
        ) : null}
        <Link
          href="/shadow"
          className="flex min-h-14 items-center justify-center rounded-[var(--radius-md)] bg-[var(--accent-soft)] text-base font-semibold text-[var(--accent)]"
        >
          Pick another recording
        </Link>
      </div>
    );
  }

  const ready = Boolean(loaded && line && spansOf(position));
  const hasDialects = new Set(text.lines.map((item) => item.dialect)).size > 1;

  return (
    <div className="flex min-h-[calc(100dvh-env(safe-area-inset-top)-2.5rem)] flex-col gap-5 pb-52">
      <FocusMode />
      {loaded ? <audio ref={audioRef} src={loaded.url} preload="auto" /> : null}
      <audio ref={takeRef} />

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => router.push("/shadow")}
          aria-label="Stop shadowing"
          className="-ml-2.5 flex size-11 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] active:bg-[var(--surface-hover)]"
        >
          <Icon name="close" />
        </button>
        <h1 className="truncate text-sm text-[var(--ink-muted)]">{text.title}</h1>
        <p className="shrink-0 text-sm tabular-nums text-[var(--ink-muted)]">
          {position + 1} / {lines.length}
        </p>
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        <Segments
          label="Exercise"
          value={prefs.mode}
          options={[
            ["repeat", "Repeat after"],
            ["along", "Speak along"],
          ]}
          onChange={(mode) => {
            stop();
            setShadowPrefs({ mode });
          }}
        />
        {hasDialects ? (
          <Segments
            label="Speakers"
            value={prefs.dialect}
            options={DIALECTS.map((d) => [d, d === "all" ? "All" : d])}
            onChange={(dialect) => {
              stop();
              setPosition(0);
              setShadowPrefs({ dialect });
            }}
          />
        ) : null}
      </div>

      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        {line?.speaker ? (
          <p className="text-sm text-[var(--ink-muted)]">
            <span className="font-semibold text-[var(--ink)]">{line.speaker}</span>
            {" · "}
            {line.dialect}
          </p>
        ) : null}
        {line && prefs.showText ? (
          <Arabic
            key={line.number}
            className="w-full text-[1.85rem] leading-[1.8] motion-safe:animate-[reveal_200ms_ease-out]"
          >
            {line.arabic}
          </Arabic>
        ) : (
          <span className="flex size-24 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
            <Icon name="sound" className="size-10" />
          </span>
        )}
        {line?.meaning && prefs.showMeaning ? (
          <p className="text-[var(--ink-muted)]">{line.meaning}</p>
        ) : null}
        <div className="flex flex-wrap justify-center gap-x-1">
          <TextButton onClick={() => setShadowPrefs({ showText: !prefs.showText })}>
            {prefs.showText ? "Hide text" : "Show text"}
          </TextButton>
          {line?.meaning ? (
            <TextButton onClick={() => setShadowPrefs({ showMeaning: !prefs.showMeaning })}>
              {prefs.showMeaning ? "Hide meaning" : "Show meaning"}
            </TextButton>
          ) : null}
          {ready ? (
            <TextButton onClick={() => setFixing(true)}>Fix timing</TextButton>
          ) : null}
        </div>
      </div>

      <ActionBar>
        <div className="flex flex-col gap-3">
          {notice ? (
            <p role="alert" className="text-center text-sm text-[var(--danger)]">
              {notice}
            </p>
          ) : timing?.shaky && ready ? (
            <p className="text-center text-sm text-[var(--ink-muted)]">
              Line timing is uncertain here. Use Fix timing if a line is cut.
            </p>
          ) : null}
          {fixing && ready ? (
            <div className="ui-panel flex w-full flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm text-[var(--ink-muted)]">
                  Does this line start at the wrong moment? Move it and listen.
                </p>
                <button
                  type="button"
                  onClick={() => setFixing(false)}
                  className="-my-2 min-h-11 px-2 text-sm font-semibold text-[var(--accent)]"
                >
                  Done
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => nudge(-NUDGE_MS)} className="min-h-12 rounded-[var(--radius-md)] bg-[var(--surface-hover)] font-medium">
                  Start earlier
                </button>
                <button type="button" onClick={() => nudge(NUDGE_MS)} className="min-h-12 rounded-[var(--radius-md)] bg-[var(--surface-hover)] font-medium">
                  Start later
                </button>
              </div>
              <Link href={`/texts/${text.id}`} className="text-sm text-[var(--accent)]">
                Far off? Set the starts on the text page
              </Link>
            </div>
          ) : null}
          {fixing && ready ? null : <PhaseBar phase={phase} />}
          <div className="grid grid-cols-[1fr_auto_auto_auto_1fr] items-center gap-3">
            <button
              type="button"
              onClick={() => {
                stop();
                const i = RATES.indexOf(prefs.rate);
                setShadowPrefs({ rate: RATES[(i + 1) % RATES.length]! });
              }}
              aria-label={`Speed ${prefs.rate}, tap to change`}
              className="min-h-12 justify-self-start rounded-full px-3 text-sm font-semibold tabular-nums text-[var(--accent)] active:bg-[var(--accent-soft)]"
            >
              {prefs.rate}×
            </button>
            <RoundButton label="Previous line" icon="back" onClick={() => goTo(position - 1)} />
            <button
              type="button"
              disabled={!ready}
              onClick={() => (running ? stop() : void practise(position))}
              aria-label={running ? "Pause" : "Play"}
              className="flex size-[4.5rem] items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)] active:scale-95 disabled:opacity-50"
            >
              <Icon name={running ? "pause" : "play"} className="size-8" />
            </button>
            <RoundButton label="Next line" icon="chevron" onClick={() => goTo(position + 1)} />
            {prefs.mode === "repeat" ? (
              <button
                type="button"
                onClick={() => void toggleMic()}
                aria-pressed={recording}
                aria-label="Record me and play it back"
                className={`flex size-12 items-center justify-center justify-self-end rounded-full ${
                  recording
                    ? "bg-[var(--grade-again)] text-[var(--background)]"
                    : "text-[var(--accent)] active:bg-[var(--accent-soft)]"
                }`}
              >
                <Icon name="mic" />
              </button>
            ) : null}
          </div>
          {failed ? (
            <button
              type="button"
              onClick={() => {
                setFailed(false);
                setAttempt(attempt + 1);
                // A new signed link, in case the old one ran out.
                router.refresh();
              }}
              className="text-center text-sm text-[var(--danger)]"
            >
              The recording did not load. Tap to try again.
            </button>
          ) : !loaded ? (
            <LoadingLine className="justify-center">Loading the recording…</LoadingLine>
          ) : !ready ? (
            <Link href={`/texts/${text.id}`} className="text-center text-sm text-[var(--accent)]">
              Couldn&apos;t find where this line starts. Set it on the text page.
            </Link>
          ) : null}
        </div>
      </ActionBar>
    </div>
  );
}

function PhaseBar({ phase }: { phase: Phase | null }) {
  const yours = phase?.kind === "speak" || phase?.kind === "along";
  const color = yours ? "var(--grade-hard)" : "var(--accent)";
  return (
    <div className="flex flex-col gap-2">
      <p className="flex min-h-6 items-baseline justify-center gap-2" aria-live="polite">
        <span className="text-base font-semibold" style={{ color }}>
          {phase ? PHASE_LABEL[phase.kind] : ""}
        </span>
        {phase && phase.parts > 1 ? (
          <span className="text-sm tabular-nums text-[var(--ink-muted)]">
            {phase.part + 1} of {phase.parts}
          </span>
        ) : null}
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--line)]" aria-hidden="true">
        {phase ? (
          <span
            key={`${phase.kind}-${phase.part}-${phase.ms}`}
            className="block h-full origin-left animate-[fill_linear_both]"
            style={{ background: color, animationDuration: `${phase.ms}ms` }}
          />
        ) : null}
      </div>
    </div>
  );
}

function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-full bg-[var(--surface-hover)] p-1">
      {options.map(([id, name]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`min-h-10 rounded-full px-3.5 text-sm font-medium ${
            value === id
              ? "bg-[var(--surface-raised)] text-[var(--ink)] shadow-sm"
              : "text-[var(--ink-muted)]"
          }`}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

function RoundButton({
  label,
  icon,
  onClick,
}: {
  label: string;
  icon: "back" | "chevron";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex size-12 items-center justify-center rounded-full bg-[var(--surface-hover)] text-[var(--ink)] active:scale-95"
    >
      <Icon name={icon} />
    </button>
  );
}

function TextButton({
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
      className="min-h-11 rounded-full px-3 text-sm text-[var(--accent)] active:bg-[var(--accent-soft)]"
    >
      {children}
    </button>
  );
}
