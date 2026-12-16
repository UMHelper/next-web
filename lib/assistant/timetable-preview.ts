import { z } from "zod";

import { formatAcademicYear } from "@/lib/config/term-format";
import { resolveCandidate } from "@/lib/assistant/timetable-candidates";
import type { TimetableState } from "@/lib/assistant/timetable-context";
import type { TimetableToolDeps } from "@/lib/assistant/timetable-tools";
import { analyzeTimetable, sectionLabel, type AnalyzedConflict } from "@/lib/timetable/analysis";
import type { ImportPair, ImportResolution } from "@/lib/timetable/import";
import {
  computeProposal,
  importProposal,
  planVersion,
  timetableProposalSchema,
  UNRESOLVED_REASONS,
  type ProposalOperation,
  type TimetableProposal,
  type UnresolvedItem,
} from "@/lib/timetable/proposal";
import {
  normalizeCourseCode,
  planSectionSchema,
  TIMETABLE_LIMITS,
  WEEKDAYS,
  type PlanSection,
  type Weekday,
} from "@/lib/timetable/schema";

export const PREVIEW_TIMETABLE_TOOL_NAME = "propose_timetable_change";
export const PREVIEW_TIMETABLE_DESCRIPTION =
  "Do not call this to say what is on the timetable, whether a day is free, whether any clash remains, or for a what-if that names no section: those are text answers from the timetable context. Show the student's saved timetable, or propose a change to it that the student approves on a card. With no add, remove or source it shows the saved timetable read-only: call it when the student asks to see or show their timetable or week, or where a conflict is on the grid. To propose a change, pass sections to add or switch to in add (code, instructor and section; a section of a course already in the timetable switches that course) and courses to drop in remove, at most 30 in total. With source pasted_import it proposes importing the timetable the student pasted into the chat; pass no add or remove with it. This call never saves anything: the student must press Approve on the card, so never say a change was saved, added or removed. leaving lists sections the change would remove; for an import it assumes Replace, and the card also offers Merge and New plan. proposal.unresolved lists requested items that could not be included and why. If it returns needs_section, list the sections it returned and ask which one; never pick one. If it returns not_found, call get_course_sections for that course and propose one listed section once. Do not call it again just to focus on one day or re-check clashes of a preview already shown. This tool resolves and validates the named sections itself; do not call get_course_sections for them first. When two or more named sections are in question, preview them together: do not call check_plan_conflicts first for the same sections, because individual check_plan_conflicts results do not prove mutual compatibility; the preview already includes conflicts with the saved plan and between the added sections. facts.week is the deterministic weekly schedule; use it instead of reconstructing days or times from prose. Do not call it to explain the timetable, list what is on it, or answer whether any clash remains; those are text answers from the timetable context.";
export const MAX_PROPOSAL_OPERATIONS = TIMETABLE_LIMITS.maxSections;

const weekdaySchema = z.enum(WEEKDAYS);

export const previewTimetableParameters = z.object({
  add: z
    .array(
      z.object({
        code: z.string().min(1).max(20).describe("Course code, e.g. ECON1001"),
        instructor: z.string().min(1).max(80).describe("Instructor name in English, e.g. CHAN TAI MAN"),
        section: z.string().min(1).max(20).optional().describe("Section number, e.g. 001"),
      }),
    )
    .max(MAX_PROPOSAL_OPERATIONS)
    .optional()
    .describe("Sections to add or switch to; a section of a course already in the timetable switches that course"),
  remove: z
    .array(z.object({ code: z.string().min(1).max(20).describe("Course code to drop, e.g. ECON1001") }))
    .max(MAX_PROPOSAL_OPERATIONS)
    .optional()
    .describe("Courses to drop from the timetable"),
  source: z
    .enum(["pasted_import"])
    .optional()
    .describe("pasted_import imports the timetable the student pasted into this chat; pass no add or remove with it"),
  focusDay: weekdaySchema.optional().describe("Weekday to focus the preview on"),
});

export type PreviewTimetableInput = z.infer<typeof previewTimetableParameters>;

export type PreviewSection = PlanSection & { origin: "saved" | "added"; replaces?: string };

export type TimetablePreviewResult =
  | {
      status: "ready";
      kind: "saved" | "hypothetical";
      plan: { name: string; year: number; sem: number } | null;
      term: string;
      version: string | null;
      focusDay: Weekday;
      sections: PreviewSection[];
      replaced: string[];
      partial: string[];
      facts: {
        conflicts: AnalyzedConflict[];
        unscheduled: string[];
        complete: boolean;
        week?: Array<{ day: Weekday; meetings: string[] }>;
      };
      leaving?: string[];
      proposal?: TimetableProposal;
    }
  | {
      status: "needs_section";
      courseCode: string;
      instructor: string;
      options: Array<{ section: string; meetings: string[] }>;
    }
  | { status: "no_timetable"; timetable: "no_plan" | "loading" | "unavailable" }
  | { status: "term_mismatch"; planTerm: string; catalogTerm: string }
  | { status: "not_found"; courseCode: string; instructor: string; section?: string }
  | { status: "no_pasted_timetable" }
  | { status: "nothing_to_import"; unresolved: UnresolvedItem[] }
  | { status: "too_many_sections"; count: number; limit: number }
  | { status: "invalid_request" }
  | { status: "temporarily_unavailable" };

const analyzedConflictSchema = z
  .object({
    day: weekdaySchema,
    a: z.string(),
    b: z.string(),
    aTime: z.string(),
    bTime: z.string(),
    overlap: z.string(),
  })
  .strict();

const previewSectionSchema = planSectionSchema
  .extend({
    origin: z.enum(["saved", "added"]),
    replaces: z.string().optional(),
  })
  .strict();

const unresolvedItemSchema = z.object({ label: z.string(), reason: z.enum(UNRESOLVED_REASONS) }).strict();

export const timetablePreviewResultSchema: z.ZodType<TimetablePreviewResult, z.ZodTypeDef, unknown> = z.union([
  z
    .object({
      status: z.literal("ready"),
      kind: z.enum(["saved", "hypothetical"]),
      plan: z
        .object({ name: z.string(), year: z.number(), sem: z.number() })
        .strict()
        .nullable(),
      term: z.string(),
      version: z.string().nullable(),
      focusDay: weekdaySchema,
      sections: z.array(previewSectionSchema),
      replaced: z.array(z.string()),
      partial: z.array(z.string()),
      facts: z
        .object({
          conflicts: z.array(analyzedConflictSchema),
          unscheduled: z.array(z.string()),
          complete: z.boolean(),
          week: z
            .array(z.object({ day: weekdaySchema, meetings: z.array(z.string()) }).strict())
            .optional(),
        })
        .strict(),
      leaving: z.array(z.string()).optional(),
      proposal: timetableProposalSchema.optional(),
    })
    .strict(),
  z
    .object({
      status: z.literal("needs_section"),
      courseCode: z.string(),
      instructor: z.string(),
      options: z.array(z.object({ section: z.string(), meetings: z.array(z.string()) }).strict()),
    })
    .strict(),
  z.object({ status: z.literal("no_timetable"), timetable: z.enum(["no_plan", "loading", "unavailable"]) }).strict(),
  z
    .object({
      status: z.literal("term_mismatch"),
      planTerm: z.string(),
      catalogTerm: z.string(),
    })
    .strict(),
  z
    .object({
      status: z.literal("not_found"),
      courseCode: z.string(),
      instructor: z.string(),
      section: z.string().optional(),
    })
    .strict(),
  z.object({ status: z.literal("no_pasted_timetable") }).strict(),
  z.object({ status: z.literal("nothing_to_import"), unresolved: z.array(unresolvedItemSchema) }).strict(),
  z.object({ status: z.literal("too_many_sections"), count: z.number(), limit: z.number() }).strict(),
  z.object({ status: z.literal("invalid_request") }).strict(),
  z.object({ status: z.literal("temporarily_unavailable") }).strict(),
]);

const planTermMismatch = (state: Extract<TimetableState, { status: "ready" }>, catalogTerm: { year: number; sem: number }) =>
  state.plan.year !== catalogTerm.year || state.plan.sem !== catalogTerm.sem;

const stripPreviewSection = (section: PreviewSection): PlanSection => {
  const { origin: _origin, replaces: _replaces, ...plan } = section;
  return plan;
};

const focusDayForPreview = (
  requested: Weekday | undefined,
  analysis: ReturnType<typeof analyzeTimetable>,
  sections: PlanSection[],
): Weekday => {
  if (requested) return requested;
  const firstConflict = analysis.conflicts[0]?.day;
  if (firstConflict) return firstConflict;
  for (const day of WEEKDAYS) {
    if (sections.some((section) => section.schedules.some((schedule) => schedule.date === day))) {
      return day;
    }
  }
  return "MON";
};

const readyPreview = (input: {
  kind: "saved" | "hypothetical";
  plan: { name: string; year: number; sem: number } | null;
  term: string;
  version: string | null;
  focusDay: Weekday | undefined;
  sections: PreviewSection[];
  replaced: string[];
  partial: string[];
  leaving?: string[];
  proposal?: TimetableProposal;
}): TimetablePreviewResult => {
  const planSections = input.sections.map(stripPreviewSection);
  const analysis = analyzeTimetable(planSections, { partial: input.partial });
  return {
    status: "ready",
    kind: input.kind,
    plan: input.plan,
    term: input.term,
    version: input.version,
    focusDay: focusDayForPreview(input.focusDay, analysis, planSections),
    sections: input.sections,
    replaced: input.replaced,
    partial: input.partial,
    facts: {
      conflicts: analysis.conflicts,
      unscheduled: analysis.unscheduled,
      complete: analysis.complete,
      week: analysis.days.map((day) => ({
        day: day.day,
        meetings: day.meetings.map((meeting) => `${meeting.label} ${meeting.start}-${meeting.end}`),
      })),
    },
    ...(input.leaving ? { leaving: input.leaving } : {}),
    ...(input.proposal ? { proposal: input.proposal } : {}),
  };
};

export async function runPreviewTimetable(
  state: TimetableState,
  args: unknown,
  deps: TimetableToolDeps,
  pasted: readonly ImportPair[] = [],
): Promise<TimetablePreviewResult> {
  const parsed = previewTimetableParameters.safeParse(args);
  if (!parsed.success) return { status: "invalid_request" };

  const additions = parsed.data.add ?? [];
  const removals = parsed.data.remove ?? [];
  const importing = parsed.data.source === "pasted_import";
  const editCount = additions.length + removals.length;
  if (editCount > MAX_PROPOSAL_OPERATIONS) return { status: "invalid_request" };
  if (importing && editCount > 0) return { status: "invalid_request" };
  if (importing && pasted.length === 0) return { status: "no_pasted_timetable" };

  let catalogTerm: { year: number; sem: number };
  try {
    catalogTerm = await deps.loadCatalogTerm();
  } catch {
    return { status: "temporarily_unavailable" };
  }
  const catalogTermLabel = formatAcademicYear(catalogTerm.year, catalogTerm.sem);

  if (!importing && editCount === 0) {
    if (state.status !== "ready") {
      return { status: "no_timetable", timetable: state.status };
    }
    if (planTermMismatch(state, catalogTerm)) {
      return {
        status: "term_mismatch",
        planTerm: formatAcademicYear(state.plan.year, state.plan.sem),
        catalogTerm: catalogTermLabel,
      };
    }
    return readyPreview({
      kind: "saved",
      plan: { name: state.plan.name, year: state.plan.year, sem: state.plan.sem },
      term: formatAcademicYear(state.plan.year, state.plan.sem),
      version: state.version,
      focusDay: parsed.data.focusDay,
      sections: state.plan.sections.map((section): PreviewSection => ({ ...section, origin: "saved" })),
      replaced: [],
      partial: [],
    });
  }

  if (state.status === "loading" || state.status === "unavailable") {
    return { status: "no_timetable", timetable: state.status };
  }

  if (state.status === "ready" && planTermMismatch(state, catalogTerm)) {
    return {
      status: "term_mismatch",
      planTerm: formatAcademicYear(state.plan.year, state.plan.sem),
      catalogTerm: catalogTermLabel,
    };
  }

  const savedSections = state.status === "ready" ? state.plan.sections : [];
  const baseVersion = state.status === "ready" ? state.version : planVersion([]);
  const operations: ProposalOperation[] = [];
  const unresolved: UnresolvedItem[] = [];
  const partial: string[] = [];
  let kind: TimetableProposal["kind"] = "edit";

  if (importing) {
    if (!deps.resolveImport) return { status: "temporarily_unavailable" };
    let resolution: ImportResolution;
    try {
      resolution = await deps.resolveImport([...pasted], catalogTerm);
    } catch {
      return { status: "temporarily_unavailable" };
    }
    const proposal = importProposal(resolution, baseVersion);
    if (resolution.resolved.length === 0) {
      return { status: "nothing_to_import", unresolved: proposal.unresolved };
    }
    kind = "import";
    operations.push(...proposal.operations);
    unresolved.push(...proposal.unresolved);
  } else {
    for (const removal of removals) {
      const code = normalizeCourseCode(removal.code);
      if (savedSections.some((section) => normalizeCourseCode(section.courseCode) === code)) {
        operations.push({ type: "remove", courseCode: code });
      } else {
        unresolved.push({ label: code, reason: "not_in_plan" });
      }
    }

    for (const addition of additions) {
      const resolution = await resolveCandidate(
        { code: addition.code, instructor: addition.instructor, section: addition.section },
        deps.loadSections,
      );

      if (resolution.status === "not_found") {
        return {
          status: "not_found",
          courseCode: addition.code.toUpperCase(),
          instructor: addition.instructor,
          ...(addition.section !== undefined ? { section: addition.section } : {}),
        };
      }
      if (resolution.status === "temporarily_unavailable") {
        return { status: "temporarily_unavailable" };
      }

      if (addition.section === undefined && resolution.options.length > 1) {
        return {
          status: "needs_section",
          courseCode: resolution.courseCode,
          instructor: resolution.instructor,
          options: resolution.options.map((option) => ({
            section: option.section,
            meetings: option.meetings,
          })),
        };
      }

      const option = resolution.options[0];
      if (option.unsupportedMeetings > 0) partial.push(sectionLabel(option.planSection));
      operations.push({ type: "add", section: option.planSection });
    }
  }

  const computed = computeProposal(savedSections, operations);
  if (computed.status === "too_many_sections") return computed;

  const sections = computed.sections.flatMap((section): PreviewSection[] => {
    const { change, replaces, ...plan } = section;
    if (change === "leaving") return [];
    if (change === "saved") return [{ ...plan, origin: "saved" }];
    return [{ ...plan, origin: "added", ...(replaces ? { replaces } : {}) }];
  });

  return readyPreview({
    kind: "hypothetical",
    plan: state.status === "ready" ? { name: state.plan.name, year: state.plan.year, sem: state.plan.sem } : null,
    term: state.status === "ready" ? formatAcademicYear(state.plan.year, state.plan.sem) : catalogTermLabel,
    version: state.status === "ready" ? state.version : null,
    focusDay: parsed.data.focusDay,
    sections,
    replaced: sections.flatMap((section) => (section.replaces ? [section.replaces] : [])),
    partial,
    leaving: computed.leaving,
    proposal: { kind, baseVersion, operations, unresolved },
  });
}

export type TimetablePreviewView =
  | { kind: "result"; data: TimetablePreviewResult }
  | { kind: "malformed" };

export function parseTimetablePreviewResult(content: string): TimetablePreviewView {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { kind: "malformed" };
  }
  const result = timetablePreviewResultSchema.safeParse(parsed);
  if (!result.success) return { kind: "malformed" };
  return { kind: "result", data: result.data };
}
