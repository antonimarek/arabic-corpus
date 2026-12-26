"use client";

import { useEffect, useSyncExternalStore } from "react";

import type { DailySession } from "@/lib/daily-session";
import { isStale, utcDay } from "@/lib/today-copy";
import { IDLE_TODAY, TodayStore } from "@/lib/today-store";

declare global {
  interface Window {
    /** Set by public/sw.js inside the saved copy of Today. */
    __savedToday?: boolean;
  }
}

// These two names are shared with public/sw.js.
const PAGES = "pages-v2";
const OPENING = "/__opening";
const RELOADED_KEY = "corpus:reloaded-from";
const SAVE_DELAY_MS = 2500;

let shared: TodayStore | null = null;

export function todayStore(): TodayStore {
  shared ??= new TodayStore(
    (...args) => fetch(...args),
    () => window.location.assign("/login"),
  );
  return shared;
}

const subscribe = (listener: () => void) => todayStore().subscribe(listener);
const snapshot = () => todayStore().snapshot();
const serverSnapshot = () => IDLE_TODAY;

function onVisible(listener: () => void) {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}
const currentDay = () => utcDay();
const noDay = () => null;

/** Today's date, or null while rendering on the server and hydrating. */
export function useDay(): string | null {
  return useSyncExternalStore(onVisible, currentDay, noDay);
}

async function pagesCache() {
  return "caches" in window ? caches.open(PAGES) : null;
}

/** Load the page from the server, not from the saved copy. */
async function reloadFromServer() {
  await (await pagesCache())?.put(OPENING, new Response(""));
  window.location.reload();
}

/**
 * Keeps an open Today page current: right after it opened from the saved copy,
 * and when the app comes back after a while. `busy` while cards are on screen.
 */
export function useToday(rendered: DailySession, busy: boolean, unsent: number) {
  const { status, session, outdated } = useSyncExternalStore(
    subscribe,
    snapshot,
    serverSnapshot,
  );
  const latest = session && session.loadedAt > rendered.loadedAt ? session : rendered;

  useEffect(() => {
    // This code runs, so the copy it came with is not broken.
    void pagesCache().then((cache) => cache?.delete(OPENING));
    const saved = window.__savedToday;
    window.__savedToday = undefined;
    if (saved || isStale(rendered.loadedAt)) void todayStore().update();
    // Only on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (busy) return;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      if (status === "failed" || isStale(latest.loadedAt)) void todayStore().update();
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, [busy, status, latest.loadedAt]);

  useEffect(() => {
    if (!outdated || busy) return;
    // Once per old version, so a problem here can't reload forever.
    const from = process.env.NEXT_PUBLIC_APP_BUILT_AT ?? "";
    if (sessionStorage.getItem(RELOADED_KEY) === from) return;
    sessionStorage.setItem(RELOADED_KEY, from);
    void reloadFromServer();
  }, [outdated, busy]);

  useEffect(() => {
    // The next open starts from what is on screen now. The wait keeps this out
    // of the way of a page that is still settling.
    if (busy || status !== "idle" || unsent > 0) return;
    const timer = setTimeout(
      () => navigator.serviceWorker?.controller?.postMessage("save-today"),
      SAVE_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [busy, status, unsent, latest.loadedAt]);

  return { latest, status };
}
