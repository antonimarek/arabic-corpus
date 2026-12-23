"use client";

import { useSyncExternalStore } from "react";

export type ShadowPrefs = {
  mode: "repeat" | "along";
  rate: number;
  dialect: "all" | "Syrian" | "Lebanese";
  showText: boolean;
  showMeaning: boolean;
  /** Text id to the day it was last finished. */
  finished: Record<string, string>;
};

const KEY = "corpus:shadow";
const DEFAULTS: ShadowPrefs = {
  mode: "repeat",
  rate: 1,
  dialect: "all",
  showText: true,
  showMeaning: false,
  finished: {},
};

let current: ShadowPrefs | null = null;
const listeners = new Set<() => void>();

function read(): ShadowPrefs {
  if (!current) {
    try {
      current = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    } catch {
      current = DEFAULTS;
    }
  }
  return current!;
}

export function setShadowPrefs(change: Partial<ShadowPrefs>): void {
  current = { ...read(), ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Storage full or blocked: the choice still holds until the app closes.
  }
  listeners.forEach((listener) => listener());
}

export function useShadowPrefs(): ShadowPrefs {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    () => DEFAULTS,
  );
}
