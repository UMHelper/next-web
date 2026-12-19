"use client";

import {
  CopilotChatConfigurationProvider,
  CopilotKitProvider,
  useAgentContext,
  useConfigureSuggestions,
  useFrontendTool,
  type Message,
} from "@copilotkit/react-core/v2";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { describeAssistantError } from "@/lib/assistant/error-message";
import { DEFAULT_HISTORY_TURNS, prepareRunMessages } from "@/lib/assistant/run-messages";
import type { RunMessage } from "@/lib/assistant/conversation";
import { NAVIGATE_DESCRIPTION, navigateParameters } from "@/lib/assistant/navigation";
import { PAGE_CONTEXT_DESCRIPTION, describePage } from "@/lib/assistant/page-context";
import { starterSuggestionsForPage } from "@/lib/assistant/starter-prompts";
import { ASSISTANT_PRODUCT_META_HEADER } from "@/lib/assistant/product-telemetry";
import { pageKindFromContext } from "@/lib/assistant/page-context-ui";
import {
  AssistantTurnMetaProvider,
  useAssistantTurnMeta,
} from "@/components/assistant/assistant-turn-meta";
import { useAssistantPlannerHint } from "@/components/assistant/use-assistant-planner-hint";
import { useTimetableContext } from "./use-timetable-context";
import { PastedImportProvider } from "./pasted-import-store";
import { usePastedImportContext } from "./use-pasted-import-context";

import { useTimetablePlanner } from "@/components/timetable/planner-provider";
import { timetableVersion } from "@/lib/timetable/analysis";

import { CatalogFilterProvider } from "./catalog-filter-store";
import { PlannerVersionContext } from "./planner-version-context";
import AssistantChat from "./assistant-chat";
import { AssistantBubble } from "./assistant-bubble";
import ResizeHandle from "./resize-handle";
import { useCourseDetailToolRender } from "./course-detail-tool-render";
import { useCourseSectionsToolRender } from "./course-sections-tool-render";
import { useTimetablePreviewToolRender } from "./timetable-preview-tool-render";
import { useSearchCatalogToolRender } from "./search-catalog-tool-render";
import { useCatalogResultsTool } from "./use-catalog-results-tool";
import { useDiscussedCourses } from "./use-discussed-courses";
import { useVisibleBlocks } from "./use-visible-blocks";
import { useNavigateTool } from "./use-navigate-tool";

const OPEN_ATTRIBUTE = "data-assistant-open";

function newAssistantThreadId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `thread-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Registers the page/timetable context and the read-only frontend tools. Kept outside
 * AssistantChat so closing the panel does not unregister anything.
 */
function AssistantTools() {
  const pathname = usePathname() ?? "/";
  const pageContext = useMemo(() => describePage(pathname), [pathname]);
  const page = useMemo(() => JSON.stringify(pageContext), [pageContext]);
  const plannerHint = useAssistantPlannerHint();

  const suggestions = useMemo(
    () => ({
      available: "before-first-message" as const,
      suggestions: starterSuggestionsForPage(pageContext, plannerHint).map((starter) => ({
        title: starter.title,
        message: starter.message,
      })),
    }),
    [pageContext, plannerHint],
  );

  useTimetableContext();
  usePastedImportContext();
  useAgentContext({ description: PAGE_CONTEXT_DESCRIPTION, value: page });
  useConfigureSuggestions(suggestions);

  const navigate = useNavigateTool();
  useCatalogResultsTool();
  useDiscussedCourses();
  useVisibleBlocks();
  useSearchCatalogToolRender();
  useCourseDetailToolRender();
  useCourseSectionsToolRender();
  useTimetablePreviewToolRender();

  useFrontendTool(
    {
      name: "navigate",
      description: NAVIGATE_DESCRIPTION,
      parameters: navigateParameters,
      handler: (input, context) =>
        navigate(input, { signal: context?.signal, agent: context?.agent }),
      followUp: true,
      reconnectBehavior: "passive",
    },
    [],
  );

  return null;
}

function AssistantCopilotRuntime({
  children,
  messageFilter,
  onError,
}: {
  children: ReactNode;
  messageFilter: (messages: Message[]) => Message[];
  onError: (input: { error: Error }) => void;
}) {
  const pathname = usePathname() ?? "/";
  const { meta } = useAssistantTurnMeta();
  const pageKind = useMemo(() => pageKindFromContext(describePage(pathname)), [pathname]);
  const headers = useMemo(
    () => ({
      [ASSISTANT_PRODUCT_META_HEADER]: JSON.stringify({
        pageKind: meta?.pageKind ?? pageKind,
        entryPoint: meta?.entryPoint ?? "unknown",
        ...(meta?.starterId ? { starterId: meta.starterId } : {}),
      }),
    }),
    [meta, pageKind],
  );

  return (
    <CopilotKitProvider
      runtimeUrl="/api/copilotkit"
      enableInspector={false}
      messageFilter={messageFilter}
      headers={headers}
      onError={onError}
    >
      {children}
    </CopilotKitProvider>
  );
}

function PlannerVersionScope({ children }: { children: ReactNode }) {
  const { activePlan } = useTimetablePlanner();
  const plannerVersion = useMemo(
    () => (activePlan ? timetableVersion(activePlan.payload.sections) : null),
    [activePlan],
  );

  return <PlannerVersionContext.Provider value={plannerVersion}>{children}</PlannerVersionContext.Provider>;
}

export default function AssistantPanel({
  suppressed,
  initialPrompt,
  autoSend,
  openToken,
  onPromptConsumed,
}: {
  suppressed: boolean;
  initialPrompt?: string | null;
  autoSend?: boolean;
  openToken?: number;
  onPromptConsumed?: () => void;
}) {
  const pathname = usePathname();
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(true);
  const [mounted, setMounted] = useState(false);
  const [threadId, setThreadId] = useState(newAssistantThreadId);
  const closeTimer = useRef<number | null>(null);
  const closing = useRef(false);
  const panelRef = useRef<HTMLElement | null>(null);
  const attachPanel = useCallback((node: HTMLElement | null) => {
    panelRef.current = node;
  }, []);

  const messageFilter = useCallback(
    (messages: Message[]) =>
      prepareRunMessages(messages as RunMessage[], DEFAULT_HISTORY_TURNS) as Message[],
    [],
  );

  const shown = rendered && !suppressed;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || suppressed) return;
    const frame = window.requestAnimationFrame(() => {
      if (!closing.current) setOpen(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [mounted, suppressed]);

  useEffect(() => {
    return () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    };
  }, []);

  const close = () => {
    closing.current = true;
    setNotice(null);
    setOpen(false);
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      setRendered(false);
      closeTimer.current = null;
    }, 300);
  };

  const reopen = () => {
    closing.current = false;
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    setRendered(true);
    setOpen(false);
    window.requestAnimationFrame(() => setOpen(true));
  };

  const lastOpenToken = useRef(openToken);
  useEffect(() => {
    if (openToken === undefined || openToken === lastOpenToken.current) return;
    lastOpenToken.current = openToken;
    if (!open) reopen();
  }, [open, openToken]);

  useLayoutEffect(() => {
    if (!shown) return;
    const root = document.documentElement;
    root.setAttribute(OPEN_ATTRIBUTE, "");
    return () => root.removeAttribute(OPEN_ATTRIBUTE);
  }, [shown]);

  if (!mounted) return null;

  return createPortal(
    <>
      <AssistantTurnMetaProvider>
      <AssistantCopilotRuntime
        messageFilter={messageFilter}
        onError={({ error }) => setNotice(describeAssistantError(error.message))}
      >
        <CopilotChatConfigurationProvider threadId={threadId} hasExplicitThreadId>
        <CatalogFilterProvider>
          <PastedImportProvider>
            <PlannerVersionScope>
              <AssistantTools />
              {shown ? (
                <AssistantChat
                  panelRef={attachPanel}
                  panelOpen={open}
                  openToken={openToken}
                  threadId={threadId}
                  onResetThread={() => setThreadId(newAssistantThreadId())}
                  initialPrompt={initialPrompt}
                  autoSend={autoSend}
                  onPromptConsumed={onPromptConsumed}
                  onClose={close}
                  notice={notice}
                  onClearNotice={() => setNotice(null)}
                />
              ) : null}
            </PlannerVersionScope>
          </PastedImportProvider>
        </CatalogFilterProvider>
        </CopilotChatConfigurationProvider>
      </AssistantCopilotRuntime>
      </AssistantTurnMetaProvider>
      <ResizeHandle visible={shown} panelRef={panelRef} />
      {open || suppressed ? null : <AssistantBubble onClick={reopen} />}
    </>,
    document.body,
  );
}
