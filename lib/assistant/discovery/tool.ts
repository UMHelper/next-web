import { defineTool } from "@copilotkit/runtime/v2";

import {
  defaultDiscoveryDeps,
  runDiscoverCourseCandidates,
  type DiscoveryDeps,
} from "@/lib/assistant/discovery/discover";
import {
  DISCOVER_COURSE_CANDIDATES_TOOL_NAME,
  discoverCourseCandidatesInputSchema,
} from "@/lib/assistant/discovery/schema";
import { recordCourseToolResult } from "@/lib/assistant/course-bind-context";
import type { CourseReferentSlot } from "@/lib/assistant/course-referent";
import { trackDiscovery, type PresentationSlot } from "@/lib/assistant/presentation";
import type { TimetableSlot } from "@/lib/assistant/timetable-context";
import type { RunTelemetry } from "@/lib/assistant/telemetry";
import { runWithToolTelemetry } from "@/lib/assistant/tool-telemetry";
import { MCP_TOOL_TIMEOUT_MS } from "@/lib/mcp/constants";

export const DISCOVER_COURSE_CANDIDATES_DESCRIPTION =
  "Ranked, fit-checked shortlists for what-to-take goals (subject, credits, schedule, topics)—not catalog browse (search_catalog). Scope needs an anchor among courseType, codePrefix, faculty, department, topics, maxSuggestedYear, or credits; excludeCodes stays in scope. For a named subject (GEST, CISC) set codePrefix or department—courseType alone is usually too broad. Topics are short keywords, not sentences. required = hard schedule rules; preferred = soft likes (tradeoffs mark compromises, e.g. no FRI). Pass reviewTerms when reviews matter. required.noClash checks each candidate vs the saved plan only; combined fit uses propose_timetable_change. Returns candidates, fit, mutualClashes, examined.*; use present_response for UI. Claim clash-free only when fit is verified_no_clash.";

export function createDiscoveryTools(
  timetable: TimetableSlot,
  presentation: PresentationSlot,
  referent?: CourseReferentSlot,
  telemetry?: RunTelemetry,
  deps: DiscoveryDeps = defaultDiscoveryDeps,
): ReturnType<typeof defineTool>[] {
  return [
    defineTool({
      name: DISCOVER_COURSE_CANDIDATES_TOOL_NAME,
      description: DISCOVER_COURSE_CANDIDATES_DESCRIPTION,
      parameters: discoverCourseCandidatesInputSchema,
      // Discovery uses trackDiscovery + runDiscoverCourseCandidates instead of runReadOnlyTool
      // so presentation ledger updates stay in one place; still read-only.
      execute: (args) =>
        runWithToolTelemetry(telemetry, DISCOVER_COURSE_CANDIDATES_TOOL_NAME, async () => {
          const result = await trackDiscovery(
            presentation.current,
            runDiscoverCourseCandidates(
              timetable.current,
              args,
              deps,
              AbortSignal.timeout(MCP_TOOL_TIMEOUT_MS),
            ),
          );
          if (referent) {
            try {
              recordCourseToolResult(referent, JSON.stringify(result));
            } catch {
              /* ignore */
            }
          }
          return result;
        }),
    }),
  ];
}
