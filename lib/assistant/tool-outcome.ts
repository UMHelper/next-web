export const TOOL_OUTCOME_CLASSES = [
  "ok",
  "empty",
  "not_found",
  "invalid_request",
  "temporarily_unavailable",
  "needs_clarification",
  "other",
] as const;

export type ToolOutcomeClass = (typeof TOOL_OUTCOME_CLASSES)[number];

const EMPTY_SEARCH_TOOLS = new Set(["search_catalog", "count_courses"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function searchLooksEmpty(result: Record<string, unknown>): boolean {
  if (typeof result.totalCount === "number") return result.totalCount === 0;
  if (Array.isArray(result.courses)) return result.courses.length === 0;
  if (Array.isArray(result.instructors)) return result.instructors.length === 0;
  return false;
}

function navigateOutcome(status: string): ToolOutcomeClass {
  if (status === "navigated" || status === "already_here" || status === "landed_elsewhere") {
    return "ok";
  }
  if (status === "not_found") return "not_found";
  if (status === "invalid_destination") return "invalid_request";
  if (status === "timeout" || status === "busy" || status === "unavailable") {
    return "temporarily_unavailable";
  }
  return "other";
}

/** Maps a tool return value to a bounded outcome class. Never reads free text. */
export function classifyToolOutcome(toolName: string, result: unknown): ToolOutcomeClass {
  if (!isRecord(result)) return "ok";

  const error = result.error;
  if (error === "invalid_request") return "invalid_request";
  if (error === "not_found") return "not_found";
  if (error === "temporarily_unavailable") return "temporarily_unavailable";

  const status = result.status;
  if (typeof status === "string") {
    if (status === "needs_clarification") return "needs_clarification";
    if (status === "not_found") return "not_found";
    if (status === "invalid_request") return "invalid_request";
    if (status === "temporarily_unavailable") return "temporarily_unavailable";
    if (status === "rejected") return "invalid_request";
    if (toolName === "navigate") return navigateOutcome(status);
    if (
      toolName === "propose_timetable_change" ||
      toolName === "check_plan_conflicts" ||
      toolName === "filter_catalog_results"
    ) {
      if (status === "ready" || status === "requested" || status === "filtered") return "ok";
      if (status === "no_match" || status === "no_timetable") return "empty";
    }
    if (status === "requested" || status === "ready") return "ok";
  }

  if (EMPTY_SEARCH_TOOLS.has(toolName) && searchLooksEmpty(result)) return "empty";

  if (toolName === "get_instructor" && Array.isArray(result.courses) && result.courses.length === 0) {
    return "empty";
  }

  if (toolName === "get_course_sections" && Array.isArray(result.sections) && result.sections.length === 0) {
    return "empty";
  }

  if (
    toolName === "discover_course_candidates" &&
    Array.isArray(result.candidates) &&
    result.candidates.length === 0
  ) {
    return "empty";
  }

  return "ok";
}

export function parseToolResultContent(content: unknown): unknown {
  if (typeof content === "string") {
    try {
      return JSON.parse(content) as unknown;
    } catch {
      return undefined;
    }
  }
  return content;
}