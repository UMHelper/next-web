import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@copilotkit/runtime/v2", () => ({ defineTool: (config: unknown) => config }));
vi.mock("@/lib/supabase/server", () => ({ default: { from: vi.fn() } }));

import type { ZodTypeAny } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";

import { ASSISTANT_PROMPT } from "@/lib/assistant/prompt";
import { PRESENT_RECEIPT_NOTE, createPresentationLedger, executePresentResponse, trackLookup } from "@/lib/assistant/presentation";
import { createAssistantTools } from "@/lib/assistant/tools";
import { runDiscoverCourseCandidates } from "@/lib/assistant/discovery/discover";
import { DISCOVER_COURSE_CANDIDATES_DESCRIPTION } from "@/lib/assistant/discovery/tool";
import { NAVIGATE_DESCRIPTION } from "@/lib/assistant/navigation";
import { FILTER_CATALOG_RESULTS_DESCRIPTION } from "@/lib/assistant/catalog-result-sets";
import { PRODUCT_TELEMETRY_CONTEXT_DESCRIPTION } from "@/lib/assistant/product-telemetry";
import { CONFLICT_VERIFICATION_CONTEXT_DESCRIPTION } from "@/lib/assistant/conflict-verification";
import { timetableVersion } from "@/lib/timetable/analysis";
import { normalizePlanSection } from "@/lib/timetable/schema";
import { offer, pool, poolCourse, pwcRow } from "@/tests/fixtures/discovery-pool";
import { modelText } from "@/tests/assistant/model-text";

const TERM = { year: 2026, sem: 1 };
const plan = [
  normalizePlanSection({
    courseCode: "GEGA1000",
    prof: "CHAN",
    section: "007",
    schedules: [
      { date: "MON", time: "13:00-14:15", location: "E11" },
      { date: "THU", time: "13:00-14:15", location: "E11" },
    ],
  }),
];

describe("batch e payload measure", () => {
  it("prints static and payload sizes", async () => {
    const tools = createAssistantTools();
    const descChars = tools.reduce((sum, tool) => sum + (tool.description?.length ?? 0), 0);
    const schemaChars = tools.reduce((sum, tool) => {
      if (!tool.parameters) return sum;
      return sum + JSON.stringify(zodToJsonSchema(tool.parameters as ZodTypeAny)).length;
    }, 0);
    const discovery = await runDiscoverCourseCandidates(
      {
        status: "ready",
        plan: { name: "Plan", year: 2026, sem: 1, sections: plan },
        currentTerm: TERM,
        otherPlansThisTerm: 0,
        localOnly: false,
        truncated: false,
        version: timetableVersion(plan),
      },
      { scope: { codePrefix: "CISC" } },
      {
        loadCatalogTerm: async () => TERM,
        loadPool: async () =>
          pool({
            courses: [poolCourse({ courseCode: "CISC1001", department: "CIS", faculty: "FST" })],
            instructorRows: [pwcRow({ pwcId: 101, courseCode: "CISC1001", instructor: "LEE" })],
            offers: [offer(101, "001", ["MON 13:30-14:45 E11", "THU 13:30-14:45 E11"])],
          }),
        loadReviews: async () => [],
      },
    );
    const ledger = createPresentationLedger();
    await trackLookup(ledger, "get_course", { code: "GELH1000" }, Promise.resolve({ course: { courseCode: "GELH1000" } }));
    const receipt = await executePresentResponse(
      { show: [{ component: "course_detail", course: "GELH1000" }] },
      ledger,
    );
    const report = {
      promptChars: ASSISTANT_PROMPT.length,
      promptMentionsRatingScale: ASSISTANT_PROMPT.includes("ratingScale"),
      serverToolDescChars: descChars,
      serverToolSchemaChars: schemaChars,
      discoveryDescChars: DISCOVER_COURSE_CANDIDATES_DESCRIPTION.length,
      navigateDescChars: NAVIGATE_DESCRIPTION.length,
      filterDescChars: FILTER_CATALOG_RESULTS_DESCRIPTION.length,
      modelTextChars: modelText().length,
      productTelemetryDescChars: PRODUCT_TELEMETRY_CONTEXT_DESCRIPTION.length,
      conflictVerificationDescChars: CONFLICT_VERIFICATION_CONTEXT_DESCRIPTION.length,
      presentReceiptNoteChars: PRESENT_RECEIPT_NOTE.length,
      presentReceiptJsonChars: JSON.stringify(receipt).length,
      discoveryJsonChars: JSON.stringify(discovery).length,
      discoveryHasRatingScale: JSON.stringify(discovery).includes("ratingScale"),
      discoveryNotes: "notes" in discovery ? discovery.notes : discovery,
    };
    console.log(JSON.stringify(report, null, 2));
    expect(report.promptChars).toBeGreaterThan(0);
  });
});
