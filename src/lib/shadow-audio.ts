"use client";

import { mapVoice, type Span, type VoiceMap } from "@/lib/shadow-timing";

export const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });

/** Decodes the recording off-screen, only to see where people speak. */
export async function voiceMapOf(file: Blob): Promise<VoiceMap> {
  const bytes = await file.arrayBuffer();
  let context: OfflineAudioContext;
  try {
    context = new OfflineAudioContext(1, 1, 16000);
  } catch {
    context = new OfflineAudioContext(1, 1, 44100);
  }
  const audio = await context.decodeAudioData(bytes);
  return mapVoice(audio.getChannelData(0), audio.sampleRate);
}

/**
 * Plays one stretch and resolves at its end. `play()` is called before any
 * await, because iOS only allows it directly inside a tap.
 */
export async function playSpan(
  el: HTMLAudioElement,
  span: Span,
  signal: AbortSignal,
): Promise<void> {
  const pause = () => el.pause();
  // Pause during abort() itself: later, the next line may already be playing.
  signal.addEventListener("abort", pause, { once: true });
  el.currentTime = span.startMs / 1000;
  const started = el.play();
  try {
    await started;
    while (el.currentTime * 1000 < span.endMs && !el.ended) {
      // timeupdate fires every 250 ms, late enough to hear the next speaker.
      await sleep(15, signal);
    }
    pause();
  } finally {
    signal.removeEventListener("abort", pause);
  }
}

export async function openMicrophone(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });
}

/** Records for a fixed time. The take stays in memory and is never uploaded. */
export async function recordTake(
  stream: MediaStream,
  ms: number,
  signal: AbortSignal,
): Promise<Blob> {
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => chunks.push(event.data);
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start();
  try {
    await sleep(ms, signal);
  } finally {
    if (recorder.state !== "inactive") recorder.stop();
  }
  await stopped;
  return new Blob(chunks, { type: recorder.mimeType });
}

export async function playTake(
  el: HTMLAudioElement,
  take: Blob,
  signal: AbortSignal,
): Promise<void> {
  const url = URL.createObjectURL(take);
  const ended = new Promise<void>((resolve, reject) => {
    el.onended = () => resolve();
    el.onerror = () => reject(new Error("take"));
    signal.addEventListener("abort", () => {
      el.pause();
      reject(signal.reason);
    }, { once: true });
  });
  el.src = url;
  try {
    await Promise.all([el.play(), ended]);
  } finally {
    URL.revokeObjectURL(url);
  }
}
