"use client";

import { useEffect } from "react";

export function useServiceWorker() {
  useEffect(() => {
    // In dev, cached chunks would hide code changes.
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .catch((error: unknown) => console.error("Service worker failed:", error));
  }, []);
}
