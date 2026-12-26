"use client";

import { useEffect } from "react";

/**
 * Signed out: take the saved copy of Today off this phone. Signing out moves
 * here without a page load, so the service worker doesn't notice by itself.
 */
export function ForgetSavedPages() {
  useEffect(() => {
    // Also stops a copy that is being saved right now.
    navigator.serviceWorker?.controller?.postMessage("forget-pages");
    if (!("caches" in window)) return;
    void caches
      .keys()
      .then((names) =>
        Promise.all(
          names.filter((name) => name.startsWith("pages-")).map((name) => caches.delete(name)),
        ),
      );
  }, []);
  return null;
}
