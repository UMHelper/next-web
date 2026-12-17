import { z } from "zod";

import {
  analyzeTimetable,
  sectionLabel,
  timetableVersion,
  type AnalyzedConflict,
} from "@/lib/timetable/analysis";
import type { ImportResolution } from "@/lib/timetable/import";
import {
  normalizeCourseCode,
  normalizeSection,
  planSectionSchema,
  TIMETABLE_LIMITS,
  type PlanSection,
} from "@/lib/timetable/schema";

export const IMPORT_MODES = ["replace", "merge", "new_plan"] as const;
export type ImportMode = (typeof IMPORT_MODES)[number];

export const UNRESOLVED_REASONS = ["not_offered", "duplicate_course", "not_found", "not_in_plan"] as const;
export type UnresolvedReason = (typeof UNRESOLVED_REASONS)[number];
export type UnresolvedItem = { label: string; reason: UnresolvedReason };

export type ProposalOperation =
  | { type: "add"; section: PlanSection }
  | { type: "remove"; courseCode: string }
  | { type: "import"; sections: PlanSection[] };

export type TimetableProposal = {
  kind: "edit" | "import";
  baseVersion: string;
  operations: ProposalOperation[];
  unresolved: UnresolvedItem[];
};

const operationSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add"), section: planSectionSchema }).strict(),
  z.object({ type: z.literal("remove"), courseCode: z.string().min(1).max(20) }).strict(),
  z
    .object({
      type: z.literal("import"),
      sections: z.array(planSectionSchema).max(TIMETABLE_LIMITS.maxSections),
    })
    .strict(),
]);

export const timetableProposalSchema: z.ZodType<TimetableProposal, z.ZodTypeDef, unknown> = z
  .object({
    kind: z.enum(["edit", "import"]),
    baseVersion: z.string(),
    operations: z.array(operationSchema).max(TIMETABLE_LIMITS.maxSections),
    unresolved: z
      .array(z.object({ label: z.string().max(40), reason: z.enum(UNRESOLVED_REASONS) }).strict())
      .max(TIMETABLE_LIMITS.maxSections * 2),
  })
  .strict();

export type ProposalSection = PlanSection & {
  change: "saved" | "added" | "leaving";
  replaces?: string;
};

export type ReadyProposal = {
  status: "ready";
  result: PlanSection[];
  sections: ProposalSection[];
  added: string[];
  leaving: string[];
  unchanged: string[];
  conflicts: AnalyzedConflict[];
  unscheduled: string[];
  changed: boolean;
  version: string;
};

export type ComputedProposal =
  | ReadyProposal
  | { status: "too_many_sections"; count: number; limit: number };

export const planVersion = (sections: PlanSection[]) => timetableVersion(sections);

const sameCourse = (a: string, b: string) => normalizeCourseCode(a) === normalizeCourseCode(b);

const sameSection = (a: PlanSection, b: PlanSection) =>
  sameCourse(a.courseCode, b.courseCode) && normalizeSection(a.section) === normalizeSection(b.section);

const put = (sections: PlanSection[], section: PlanSection) => {
  const index = sections.findIndex((item) => sameCourse(item.courseCode, section.courseCode));
  if (index === -1) return [...sections, section];
  return sections.map((item, position) => (position === index ? section : item));
};

export function computeProposal(
  base: PlanSection[],
  operations: ProposalOperation[],
  mode: ImportMode = "replace",
): ComputedProposal {
  const hasImport = operations.some((operation) => operation.type === "import");
  const reference = hasImport && mode === "new_plan" ? [] : base;
  const keepSaved = (section: PlanSection) =>
    reference.find((item) => sameSection(item, section)) ?? section;

  let working = [...reference];
  for (const operation of operations) {
    if (operation.type === "remove") {
      working = working.filter((item) => !sameCourse(item.courseCode, operation.courseCode));
    } else if (operation.type === "add") {
      working = put(working, keepSaved(operation.section));
    } else {
      let next = mode === "merge" ? working : [];
      for (const section of operation.sections) next = put(next, keepSaved(section));
      working = next;
    }
  }

  if (working.length > TIMETABLE_LIMITS.maxSections) {
    return { status: "too_many_sections", count: working.length, limit: TIMETABLE_LIMITS.maxSections };
  }

  const referenceKeys = new Set(reference.map((item) => item.key));
  const resultKeys = new Set(working.map((item) => item.key));
  const sections: ProposalSection[] = [
    ...working.map((item): ProposalSection => {
      if (referenceKeys.has(item.key)) return { ...item, change: "saved" };
      const replaced = reference.find(
        (old) => sameCourse(old.courseCode, item.courseCode) && !resultKeys.has(old.key),
      );
      return {
        ...item,
        change: "added",
        ...(replaced ? { replaces: sectionLabel(replaced) } : {}),
      };
    }),
    ...reference
      .filter((item) => !resultKeys.has(item.key))
      .map((item): ProposalSection => ({ ...item, change: "leaving" })),
  ];

  const labelsOf = (change: ProposalSection["change"]) =>
    sections.filter((item) => item.change === change).map(sectionLabel);
  const added = labelsOf("added");
  const leaving = labelsOf("leaving");
  const analysis = analyzeTimetable(working);

  return {
    status: "ready",
    result: working,
    sections,
    added,
    leaving,
    unchanged: labelsOf("saved"),
    conflicts: analysis.conflicts,
    unscheduled: analysis.unscheduled,
    changed: added.length > 0 || leaving.length > 0,
    version: planVersion(working),
  };
}

const pairLabel = (pair: { courseCode: string; section: string }) => `${pair.courseCode}-${pair.section}`;

export function importProposal(resolution: ImportResolution, baseVersion: string): TimetableProposal {
  return {
    kind: "import",
    baseVersion,
    operations: [{ type: "import", sections: resolution.resolved }],
    unresolved: [
      ...resolution.notOffered.map((pair) => ({ label: pairLabel(pair), reason: "not_offered" as const })),
      ...resolution.duplicates.map((pair) => ({ label: pairLabel(pair), reason: "duplicate_course" as const })),
    ],
  };
}