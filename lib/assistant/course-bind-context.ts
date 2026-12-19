import { DISCOVER_COURSE_CANDIDATES_TOOL_NAME } from "@/lib/assistant/discovery/schema";
import {
  explicitCodes,
  pageCourseFromContext,
  parsePageContext,
  seedAliasCacheFromToolPayload,
  textOf,
  type CourseReferentSlot,
  type CourseToolBindContext,
  type RunMessage,
} from "@/lib/assistant/course-referent";
import { PAGE_CONTEXT_DESCRIPTION } from "@/lib/assistant/page-context";

const COURSE_TOOLS_WITH_CODE = new Set([
  "get_course",
  "get_course_sections",
  "get_course_reviews",
  "check_plan_conflicts",
  DISCOVER_COURSE_CANDIDATES_TOOL_NAME,
  "search_catalog",
]);

function codeFromArguments(argumentsJson: string): string | null {
  let raw: unknown;
  try {
    raw = JSON.parse(argumentsJson);
  } catch {
    return null;
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as { code?: unknown };
  if (typeof record.code === "string") {
    const normalized = record.code.trim().toUpperCase();
    if (/[A-Z]{4}\d{4}/.test(normalized)) return normalized.match(/[A-Z]{4}\d{4}/)![0];
  }
  return null;
}

function collectCodesFromAssistantTurn(messages: RunMessage[], fromIndex: number): Set<string> {
  const codes = new Set<string>();
  const toolCallNames = new Map<string, string>();

  for (let i = fromIndex; i < messages.length; i += 1) {
    const message = messages[i];
    if (message.role === "assistant" && Array.isArray(message.toolCalls)) {
      for (const call of message.toolCalls) {
        if (typeof call.id === "string" && call.function?.name) {
          toolCallNames.set(call.id, call.function.name);
        }
        const name = call.function?.name ?? "";
        if (COURSE_TOOLS_WITH_CODE.has(name) && typeof call.function?.arguments === "string") {
          const code = codeFromArguments(call.function.arguments);
          if (code) codes.add(code);
        }
      }
      continue;
    }
    if (message.role === "tool" && typeof message.toolCallId === "string" && typeof message.content === "string") {
      const name = toolCallNames.get(message.toolCallId) ?? "";
      if (COURSE_TOOLS_WITH_CODE.has(name)) {
        seedAliasCacheFromToolPayload(message.content, codes);
      }
    }
  }

  return codes;
}

export function prepareCourseReferentSlot(
  slot: CourseReferentSlot,
  input: {
    context?: Array<{ description: string; value: string }>;
    messages: RunMessage[];
  },
): void {
  const context = input.context ?? [];
  const pageEntry = context.find((entry) => entry.description === PAGE_CONTEXT_DESCRIPTION);
  const page = pageEntry ? parsePageContext(pageEntry.value) : { page: "other" as const };
  slot.pageCourseCode = pageCourseFromContext(page);

  let latestUserIndex = -1;
  for (let i = input.messages.length - 1; i >= 0; i -= 1) {
    if (input.messages[i].role === "user") {
      latestUserIndex = i;
      break;
    }
  }

  const turnCodes = new Set<string>();
  if (latestUserIndex >= 0) {
    for (const code of explicitCodes(textOf(input.messages[latestUserIndex].content))) {
      turnCodes.add(code);
    }
    for (const code of collectCodesFromAssistantTurn(input.messages, latestUserIndex + 1)) {
      turnCodes.add(code);
    }
  }
  slot.codesFromTurn = turnCodes;

  if (!slot.aliasCache) {
    slot.aliasCache = new Map();
  }
  for (let i = 0; i < input.messages.length; i += 1) {
    const message = input.messages[i];
    if (message.role === "tool" && typeof message.content === "string") {
      seedAliasCacheFromToolPayload(message.content, undefined, slot.aliasCache);
    }
  }
}

async function ensureCanonical(code: string, cache: Map<string, string>): Promise<string> {
  const upper = code.trim().toUpperCase();
  const cached = cache.get(upper);
  if (cached) return cached;

  const { resolveCourseCode } = await import("@/lib/database/course-equivalences");
  const primary = await resolveCourseCode(upper);
  cache.set(upper, primary);
  if (primary !== upper) {
    cache.set(primary, primary);
  }
  return primary;
}

export async function buildCourseToolBindContext(
  slot: CourseReferentSlot,
  args: unknown,
): Promise<CourseToolBindContext> {
  const cache = slot.aliasCache ?? new Map<string, string>();
  slot.aliasCache = cache;

  const codesToResolve = new Set<string>();
  if (
    args !== null &&
    typeof args === "object" &&
    !Array.isArray(args) &&
    typeof (args as { code?: unknown }).code === "string"
  ) {
    codesToResolve.add((args as { code: string }).code);
  }

  const referent = slot.current;
  if (referent.kind === "explicit" || referent.kind === "page" || referent.kind === "ordinal" || referent.kind === "conversation") {
    codesToResolve.add(referent.courseCode);
  }
  if (referent.kind === "multiple") {
    for (const code of referent.explicitCodes) codesToResolve.add(code);
    if (referent.pageCourseCode) codesToResolve.add(referent.pageCourseCode);
    if (referent.companionCourseCode) codesToResolve.add(referent.companionCourseCode);
  }
  if (slot.pageCourseCode) codesToResolve.add(slot.pageCourseCode);

  await Promise.all([...codesToResolve].map((code) => ensureCanonical(code, cache)));

  return {
    canonicalCode: (code: string) => {
      const upper = code.trim().toUpperCase();
      return cache.get(upper) ?? upper;
    },
    pageCourseCode: slot.pageCourseCode,
    codesFromTurn: slot.codesFromTurn,
  };
}

export function recordCourseToolResult(slot: CourseReferentSlot, content: unknown): void {
  if (typeof content !== "string") return;
  if (!slot.codesFromTurn) slot.codesFromTurn = new Set();
  seedAliasCacheFromToolPayload(content, slot.codesFromTurn, slot.aliasCache);
}