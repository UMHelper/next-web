"use client";

import { MessageCircle } from "lucide-react";
import { useAuth } from "@clerk/nextjs";

import { ASSISTANT_DESKTOP_ONLY_CLASS } from "@/components/assistant/use-assistant-desktop-viewport";
import { useOpenSignInModal } from "@/lib/clerk/open-sign-in-modal";
import { openAssistant, type AssistantEntryPoint } from "@/lib/assistant/open";
import { cn } from "@/lib/utils";

export function AssistantAskButton({
  label = "Ask AI",
  labelZh = "問 AI",
  entryPoint = "page_ask",
  className,
}: {
  label?: string;
  labelZh?: string;
  entryPoint?: AssistantEntryPoint;
  className?: string;
}) {
  const { isLoaded, isSignedIn } = useAuth();
  const openSignInModal = useOpenSignInModal();

  return (
    <button
      type="button"
      className={cn(
        ASSISTANT_DESKTOP_ONLY_CLASS,
        "inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm font-medium text-foreground shadow-sm transition-colors hover:border-brand/40 hover:bg-surface-subtle",
        className,
      )}
      onClick={() => {
        if (!isLoaded) return;
        if (!isSignedIn) {
          openSignInModal();
          return;
        }
        openAssistant({ entryPoint });
      }}
    >
      <MessageCircle className="h-3.5 w-3.5 text-brand" aria-hidden />
      <span>
        {label} <span lang="zh-Hant" className="font-normal text-muted-foreground">{labelZh}</span>
      </span>
    </button>
  );
}