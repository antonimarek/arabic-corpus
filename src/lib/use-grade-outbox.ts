"use client";

import { useEffect, useSyncExternalStore } from "react";

import { saveGrade } from "@/app/(app)/today/actions";
import { GradeOutbox, IDLE_OUTBOX } from "@/lib/grade-outbox";

let shared: GradeOutbox | null = null;

export function gradeOutbox(): GradeOutbox {
  shared ??= new GradeOutbox(window.localStorage, saveGrade);
  return shared;
}

const subscribe = (listener: () => void) => gradeOutbox().subscribe(listener);
const snapshot = () => gradeOutbox().snapshot();
const serverSnapshot = () => IDLE_OUTBOX;

export function useOutboxState() {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

/** Mounted once in the shell: sends leftovers on open, resume and reconnect. */
export function useOutboxFlush() {
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "visible") void gradeOutbox().flush();
    };
    flush();
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, []);
}
