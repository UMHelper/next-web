"use client";

import {
  isAbortError,
  useRenderToolCall,
  type ToolCall,
  type ToolMessage,
} from "@copilotkit/react-core/v2";
import {
  useAgent,
  useCopilotKit,
} from "@copilotkit/react-core/v2/headless";
import { ClipboardPaste, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type RefCallback } from "react";

import { useAssistantTurnMeta } from "@/components/assistant/assistant-turn-meta";
import { useAssistantPlannerHint } from "@/components/assistant/use-assistant-planner-hint";
import { describeAssistantError } from "@/lib/assistant/error-message";
import { describePage } from "@/lib/assistant/page-context";
import { pageKindFromContext } from "@/lib/assistant/page-context-ui";
import { consumeAssistantEntry } from "@/lib/assistant/session-meta";
import { starterSuggestionsForPage } from "@/lib/assistant/starter-prompts";
import { PANEL_WIDTH_DEFAULT } from "@/lib/assistant/panel-width";
import { FILTER_CATALOG_RESULTS_TOOL_NAME } from "@/lib/assistant/catalog-tool-names";
import { detectPastedTimetable } from "@/lib/assistant/pasted-import";
import { RICH_TOOL_NAMES } from "@/lib/assistant/rich-tools";

import { useCatalogFilterStore } from "./catalog-filter-store";
import { usePastedImport } from "./pasted-import-store";
import { CatalogFilterToolResult } from "./use-catalog-results-tool";
import { AssistantChatView, type ChatSuggestion } from "./assistant-chat-view";
import { PANEL_WIDTH_VAR } from "./resize-handle";

function newMessageId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const IMPORT_MESSAGE = "Import my timetable from SI WEB.";

export default function AssistantChat({
  onClose,
  notice,
  onClearNotice,
  panelRef,
  panelOpen,
  openToken,
  threadId,
  onResetThread,
  initialPrompt,
  autoSend,
  onPromptConsumed,
}: {
  onClose: () => void;
  notice: string | null;
  onClearNotice: () => void;
  panelRef?: RefCallback<HTMLElement>;
  panelOpen?: boolean;
  openToken?: number;
  threadId: string;
  onResetThread: () => void;
  initialPrompt?: string | null;
  autoSend?: boolean;
  onPromptConsumed?: () => void;
}) {
  const pathname = usePathname() ?? "/";
  const pageContext = useMemo(() => describePage(pathname), [pathname]);
  const plannerHint = useAssistantPlannerHint();
  const { setTurnMeta } = useAssistantTurnMeta();
  const { agent, isReady } = useAgent();
  const { copilotkit } = useCopilotKit();
  const catalogFilterStore = useCatalogFilterStore();
  const renderToolCall = useRenderToolCall();
  const pastedImport = usePastedImport();
  const importAttached = pastedImport?.attached ?? false;

  const toolRenderer = useMemo(
    () => ({
      names: RICH_TOOL_NAMES,
      render: (call: ToolCall, result: ToolMessage | undefined) => {
        if (call.function.name === FILTER_CATALOG_RESULTS_TOOL_NAME) {
          const raw = result?.content;
          const resultText =
            typeof raw === "string" ? raw : raw !== undefined ? JSON.stringify(raw) : undefined;
          return (
            <CatalogFilterToolResult
              status={resultText ? "complete" : "executing"}
              result={resultText}
            />
          );
        }
        return renderToolCall({ toolCall: call, toolMessage: result });
      },
    }),
    [renderToolCall],
  );

  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const consumedPrompt = useRef<string | null>(null);

  const suggestionList = useMemo<ChatSuggestion[]>(
    () => starterSuggestionsForPage(pageContext, plannerHint),
    [pageContext, plannerHint],
  );

  const send = useCallback(
    async (raw: string, options?: { starterId?: string }) => {
      const text = raw.trim() || (importAttached ? IMPORT_MESSAGE : "");
      if (!text || !isReady || agent.isRunning) return;
      setError(null);
      onClearNotice();
      setDraft("");
      const entryPoint = options?.starterId ? "starter" : consumeAssistantEntry();
      setTurnMeta({
        entryPoint,
        starterId: options?.starterId,
        pageKind: pageKindFromContext(pageContext),
      });
      if (importAttached) pastedImport?.markSent();
      agent.addMessage({ id: newMessageId(), role: "user", content: text });
      try {
        await copilotkit.runAgent({ agent });
      } catch (cause) {
        if (isAbortError(cause)) return;
        const message = cause instanceof Error ? cause.message : String(cause);
        setError(describeAssistantError(message));
      }
    },
    [agent, copilotkit, importAttached, isReady, onClearNotice, pageContext, pastedImport, setTurnMeta],
  );

  const onComposerPaste = useCallback(
    (event: ClipboardEvent<HTMLTextAreaElement>) => {
      if (!pastedImport) return;
      const pairs = detectPastedTimetable(event.clipboardData.getData("text/plain"));
      if (!pairs) return;
      event.preventDefault();
      pastedImport.attach(pairs);
    },
    [pastedImport],
  );

  const stop = useCallback(() => {
    copilotkit.stopAgent({ agent });
  }, [agent, copilotkit]);

  const startNewChat = useCallback(() => {
    if (agent.isRunning) copilotkit.stopAgent({ agent });
    agent.setMessages([]);
    catalogFilterStore?.reset();
    pastedImport?.clear();
    onResetThread();
    setDraft("");
    setError(null);
    onClearNotice();
  }, [agent, catalogFilterStore, copilotkit, onClearNotice, onResetThread, pastedImport]);

  const clearAlert = () => {
    setError(null);
    if (notice) onClearNotice();
  };

  useEffect(() => {
    if (!initialPrompt || initialPrompt === consumedPrompt.current) return;

    if (!autoSend) {
      consumedPrompt.current = initialPrompt;
      setDraft(initialPrompt);
      onPromptConsumed?.();
      return;
    }

    if (!isReady || agent.isRunning) return;
    consumedPrompt.current = initialPrompt;
    onPromptConsumed?.();
    void send(initialPrompt);
  }, [agent.isRunning, autoSend, initialPrompt, isReady, onPromptConsumed, send]);

  // On desktop the page keeps a margin for the docked panel, so the site header
  // keeps its own style and is not covered. On mobile the panel covers the
  // viewport and the page behind it must not scroll.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const previousMargin = document.body.style.marginInlineEnd;
    const previousOverflow = document.body.style.overflow;
    const previousTransition = document.body.style.transition;
    const apply = () => {
      const mobile = window.innerWidth < 768;
      document.body.style.transition = "margin-inline-end 300ms cubic-bezier(0.4, 0, 0.2, 1)";
      document.body.style.marginInlineEnd = mobile
        ? ""
        : `var(${PANEL_WIDTH_VAR}, ${PANEL_WIDTH_DEFAULT}px)`;
      document.body.style.overflow = mobile ? "hidden" : previousOverflow;
    };
    apply();
    window.addEventListener("resize", apply);
    return () => {
      window.removeEventListener("resize", apply);
      document.body.style.marginInlineEnd = previousMargin;
      document.body.style.overflow = previousOverflow;
      document.body.style.transition = previousTransition;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const composer = {
    onPaste: onComposerPaste,
    allowEmptySubmit: importAttached,
    attachment:
      importAttached && pastedImport ? (
        <div className="mb-2 flex items-center gap-2 rounded-md border border-border bg-surface-subtle px-2 py-1 text-xs">
          <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1">Timetable detected: {pastedImport.pairs.length} sections</span>
          <button
            type="button"
            aria-label="Remove pasted timetable"
            onClick={pastedImport.clear}
            className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-3 w-3" aria-hidden />
          </button>
        </div>
      ) : null,
  };

  return (
    <AssistantChatView
      panelRef={panelRef}
      panelOpen={panelOpen}
      openToken={openToken}
      messages={agent.messages}
      suggestions={suggestionList}
      assistantPage={pageContext}
      isRunning={agent.isRunning}
      isReady={isReady}
      draft={draft}
      alert={error ?? notice}
      onDraftChange={setDraft}
      onSend={(text, meta) => void send(text, meta)}
      onStop={stop}
      onNewChat={startNewChat}
      threadId={threadId}
      pagePath={pathname}
      onClose={onClose}
      onClearAlert={clearAlert}
      toolRenderer={toolRenderer}
      composer={composer}
    />
  );
}
