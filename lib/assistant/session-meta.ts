"use client";

import type { AssistantEntryPoint } from "@/lib/assistant/open";

const ENTRY_KEY = "umeh-assistant-entry";
const TURN_KEY = "umeh-assistant-turn";

export type AssistantTurnMeta = {
  entryPoint: AssistantEntryPoint;
  starterId?: string;
  pageKind?: string;
};

export function stashAssistantEntry(entryPoint: AssistantEntryPoint): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(ENTRY_KEY, entryPoint);
  } catch {
    // ignore quota / private mode
  }
}

export function peekAssistantEntry(): AssistantEntryPoint | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const value = sessionStorage.getItem(ENTRY_KEY);
    return value ? (value as AssistantEntryPoint) : null;
  } catch {
    return null;
  }
}

export function consumeAssistantEntry(): AssistantEntryPoint {
  const value = peekAssistantEntry() ?? "unknown";
  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.removeItem(ENTRY_KEY);
    } catch {
      // ignore
    }
  }
  return value;
}

export function setAssistantTurnMeta(meta: Omit<AssistantTurnMeta, "entryPoint"> & { entryPoint?: AssistantEntryPoint }) {
  if (typeof sessionStorage === "undefined") return;
  const entryPoint = meta.entryPoint ?? peekAssistantEntry() ?? "unknown";
  try {
    sessionStorage.setItem(
      TURN_KEY,
      JSON.stringify({
        entryPoint,
        starterId: meta.starterId,
        pageKind: meta.pageKind,
      }),
    );
  } catch {
    // ignore
  }
}

export function consumeAssistantTurnMeta(): AssistantTurnMeta | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(TURN_KEY);
    sessionStorage.removeItem(TURN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AssistantTurnMeta;
    if (!parsed || typeof parsed.entryPoint !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}