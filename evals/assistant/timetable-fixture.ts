import { buildTimetableContextPayload } from "@/lib/assistant/timetable-context";
import type { TimetableContextPayload } from "@/lib/assistant/timetable-context";
import type { GetCourseInput, GetCourseOutput, GetCourseSectionsInput, GetCourseSectionsOutput } from "@/lib/mcp/schemas";
import { sectionLabel } from "@/lib/timetable/analysis";
import type { ImportPair, ImportResolution } from "@/lib/timetable/import";
import { normalizePlanSection, type PlanSection } from "@/lib/timetable/schema";
import type { LocalPlan } from "@/lib/timetable/store";
import { FIXTURE_CATALOG_SECTIONS, FIXTURE_PLAN } from "@/tests/fixtures/timetable-plan";
import { plannerState } from "@/tests/helpers/planner-state";

import * as catalog from "./catalog";

const FIXTURE_SECTIONS_BY_CODE = new Map(
  FIXTURE_CATALOG_SECTIONS.map((entry) => [entry.courseCode.toUpperCase(), entry]),
);

export async function getCourseSections(input: GetCourseSectionsInput): Promise<GetCourseSectionsOutput> {
  const code = input.code.trim().toUpperCase();
  const fixture = FIXTURE_SECTIONS_BY_CODE.get(code);
  if (fixture) return fixture;
  return catalog.getCourseSections(input);
}

const fixtureCourseOutput = (code: string, titleEn: string, instructor: string): GetCourseOutput => {
  const url = `https://umeh.top/course/${code}`;
  return {
    course: {
      courseCode: code,
      titleEn,
      titleZh: titleEn,
      credits: "3",
      faculty: "FST",
      department: "CIS",
      programLevel: "Undergraduate",
      suggestedYear: null,
      medium: "English",
      gradingSystem: null,
      courseType: null,
      duration: null,
      description: "Timetable eval fixture course.",
      isOffered: true,
      aka: [],
      url,
    },
    page: 1,
    hasMore: false,
    totalCount: 1,
    instructors: [
      {
        name: instructor,
        commentCount: 1,
        result: 3,
        attendance: 3,
        grade: 3,
        difficulty: 3,
        reward: 3,
        isOffered: true,
        reviewUrl: url,
      },
    ],
  };
};

export async function getCourse(input: GetCourseInput): Promise<GetCourseOutput> {
  const code = input.code.trim().toUpperCase();
  if (code === "MATH1010") return fixtureCourseOutput(code, "Calculus I", "HO SIU MING");
  if (code === "ECON1001") return fixtureCourseOutput(code, "Microeconomics", "CHEUNG WAI");
  return catalog.getCourse(input);
}

export function timetablePayload(plan?: LocalPlan): TimetableContextPayload {
  return buildTimetableContextPayload(plannerState(plan), { year: 2026, sem: 1 });
}

export const DEFAULT_TIMETABLE_PLAN = FIXTURE_PLAN;

export async function resolveImportPairs(
  pairs: ImportPair[],
  term: { year: number; sem: number },
): Promise<ImportResolution> {
  const resolved: PlanSection[] = [];
  const notOffered: ImportPair[] = [];
  const duplicates: ImportPair[] = [];
  const seen = new Set<string>();
  for (const pair of pairs) {
    const code = pair.courseCode.toUpperCase();
    if (seen.has(code)) {
      duplicates.push(pair);
      continue;
    }
    const entry = FIXTURE_SECTIONS_BY_CODE.get(code);
    const offered = entry?.sections.find((item) => item.section === pair.section);
    if (!entry || !offered) {
      notOffered.push(pair);
      continue;
    }
    seen.add(code);
    resolved.push(
      normalizePlanSection({
        courseCode: code,
        prof: entry.instructor,
        section: offered.section,
        schedules: offered.schedules.map((schedule) => ({
          date: schedule.weekday,
          time: `${schedule.startTime}-${schedule.endTime}`,
          location: schedule.location ?? "",
        })),
      }),
    );
  }
  return {
    term,
    resolved,
    notOffered,
    duplicates,
    noMeetingTimes: resolved.filter((section) => section.schedules.length === 0).map(sectionLabel),
  };
}
