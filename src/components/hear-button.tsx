"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

import { Icon } from "@/components/icons";

/** Levantine voices first. iPhones only ship a standard Arabic one. */
const PREFERRED = ["ar-LB", "ar-SY", "ar-JO", "ar-PS"];

function arabicVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis
    .getVoices()
    .filter((voice) => voice.lang.toLowerCase().startsWith("ar"));
  return (
    voices.find((voice) => PREFERRED.includes(voice.lang.replace("_", "-"))) ??
    voices[0]
  );
}

function subscribeVoices(onChange: () => void) {
  if (!("speechSynthesis" in window)) return () => undefined;
  window.speechSynthesis.addEventListener("voiceschanged", onChange);
  return () =>
    window.speechSynthesis.removeEventListener("voiceschanged", onChange);
}

const hasVoice = () => "speechSynthesis" in window && Boolean(arabicVoice());

type Clip = { url: string; startMs: number; endMs: number | null };

/**
 * Plays the recorded line when there is one, else the phone's Arabic voice.
 * The voice speaks standard Arabic, so it is labelled as a robot.
 */
export function HearButton({ arabic, clip }: { arabic: string; clip: Clip | null }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const canSpeak = useSyncExternalStore(subscribeVoices, hasVoice, () => false);

  useEffect(
    () => () => {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    },
    [],
  );

  if (!clip && !canSpeak) return null;

  const play = () => {
    const el = audioRef.current;
    if (clip && el) {
      el.currentTime = clip.startMs / 1000;
      void el.play().catch(() => undefined);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(
      arabic.replace(/[[\]()]/g, " ").replace(/\s*(::|\/|\s-\s)\s*/g, "، "),
    );
    const voice = arabicVoice();
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? "ar";
    utterance.rate = 0.85;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  };

  return (
    <>
      {clip ? (
        <audio
          ref={audioRef}
          src={clip.url}
          preload="metadata"
          onTimeUpdate={(event) => {
            const el = event.currentTarget;
            if (clip.endMs != null && el.currentTime >= clip.endMs / 1000) el.pause();
          }}
        />
      ) : null}
      <button
        type="button"
        onClick={play}
        aria-label={clip ? "Play recording" : "Hear it in a synthetic voice"}
        className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--accent-soft)] px-4 text-sm font-medium text-[var(--accent)] active:scale-95"
      >
        <Icon name="sound" className="size-5" />
        {clip ? "Recording" : "Robot voice"}
      </button>
    </>
  );
}
