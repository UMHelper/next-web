"use client";

import { AssistantAskButton } from "@/components/assistant/assistant-ask-button";
import { cn } from "@/lib/utils";

/** Ask AI for gradient page headers (course, review, professor). */
export function AssistantHeaderAsk({ className }: { className?: string }) {
  return (
    <AssistantAskButton
      entryPoint="page_ask"
      className={cn(
        "border border-border/60 bg-white/20 text-white shadow-none hover:bg-white/25",
        className,
      )}
    />
  );
}