"use client";

import { useSyncExternalStore } from "react";

// The 380px default sidebar leaves too little page below this width. This is a layout policy, not device detection.
export const ASSISTANT_DESKTOP_QUERY = "(min-width: 1024px)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(ASSISTANT_DESKTOP_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const isDesktop = () => window.matchMedia(ASSISTANT_DESKTOP_QUERY).matches;

/** Matches server and hydration first frame; launcher stays unmounted until desktop is known. */
export const assistantDesktopServerSnapshot = () => false;

export function useAssistantDesktopViewport(
  getServerSnapshot: () => boolean = assistantDesktopServerSnapshot,
) {
  return useSyncExternalStore(subscribe, isDesktop, getServerSnapshot);
}

/** Hides in-site assistant entry points below the same breakpoint as ASSISTANT_DESKTOP_QUERY. */
export const ASSISTANT_DESKTOP_ONLY_CLASS = "max-lg:hidden";