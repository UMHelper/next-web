"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import type { AssistantTurnMeta } from "@/lib/assistant/session-meta";

const TurnMetaContext = createContext<{
  meta: AssistantTurnMeta | null;
  setTurnMeta: (meta: AssistantTurnMeta | null) => void;
} | null>(null);

export function AssistantTurnMetaProvider({ children }: { children: ReactNode }) {
  const [meta, setTurnMeta] = useState<AssistantTurnMeta | null>(null);
  const value = useMemo(() => ({ meta, setTurnMeta }), [meta]);
  return <TurnMetaContext.Provider value={value}>{children}</TurnMetaContext.Provider>;
}

export function useAssistantTurnMeta() {
  const ctx = useContext(TurnMetaContext);
  if (!ctx) {
    throw new Error("useAssistantTurnMeta must be used within AssistantTurnMetaProvider");
  }
  return ctx;
}