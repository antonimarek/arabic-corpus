"use client";

import { useEffect } from "react";

/** While mounted, hides the header, tab bar and footer (see globals.css). */
export function FocusMode() {
  useEffect(() => {
    document.documentElement.dataset.focus = "on";
    return () => {
      delete document.documentElement.dataset.focus;
    };
  }, []);
  return null;
}
