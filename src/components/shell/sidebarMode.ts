"use client";

// Pinned vs collapsed sidebar. The value lives on <html data-sidebar> (set before first
// paint by layout.tsx) so CSS can size the sidebar without a flash; React reads it here.

import { useEffect, useSyncExternalStore } from "react";

export type SidebarMode = "pinned" | "collapsed";
const KEY = "nabira.sidebar";
const LARGE = "(min-width: 1536px)";
const listeners = new Set<() => void>();

function read(): SidebarMode {
  return document.documentElement.dataset.sidebar === "pinned" ? "pinned" : "collapsed";
}

function storedChoice(): SidebarMode | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "pinned" || v === "collapsed" ? v : null;
  } catch {
    return null;
  }
}

/** Pin or collapse, and remember the choice for this browser. */
export function setSidebarMode(mode: SidebarMode) {
  document.documentElement.dataset.sidebar = mode;
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* private mode: the choice lasts for this page only */
  }
  listeners.forEach((f) => f());
}

export function useSidebarMode(): SidebarMode {
  const mode = useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    read,
    () => "collapsed" as SidebarMode,
  );
  // Until the visitor chooses, follow the screen size as the window is resized.
  useEffect(() => {
    const mq = matchMedia(LARGE);
    const onChange = () => {
      if (storedChoice()) return;
      document.documentElement.dataset.sidebar = mq.matches ? "pinned" : "collapsed";
      listeners.forEach((f) => f());
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return mode;
}
