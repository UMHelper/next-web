"use client";

import { stashAssistantEntry } from "@/lib/assistant/session-meta";

export const OPEN_ASSISTANT_EVENT = "umeh:open-assistant";

export type AssistantEntryPoint =
  | "home_ask"
  | "palette_ask"
  | "bubble"
  | "page_ask"
  | "starter"
  | "unknown";

export type OpenAssistantDetail = {
  prompt?: string;
  autoSend?: boolean;
  entryPoint?: AssistantEntryPoint;
};

/** Opens the in-site assistant from anywhere (command palette, future buttons). */
export function openAssistant(detail: OpenAssistantDetail = {}): void {
  if (typeof window === "undefined") return;
  const entryPoint =
    detail.entryPoint ??
    (detail.autoSend ? "home_ask" : detail.prompt ? "palette_ask" : "unknown");
  stashAssistantEntry(entryPoint);
  window.dispatchEvent(
    new CustomEvent<OpenAssistantDetail>(OPEN_ASSISTANT_EVENT, { detail }),
  );
}
