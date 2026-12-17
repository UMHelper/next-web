import { loadSectionPoolForCodes } from "@/lib/assistant/data/discovery";
import type { DiscoveryPool } from "@/lib/assistant/discovery/pool";
import { buildSectionCandidates } from "@/lib/assistant/discovery/sections";
import { sectionLabel } from "@/lib/timetable/analysis";
import type { ImportPair, ImportResolution } from "@/lib/timetable/import";
import { normalizeCourseCode, normalizeSection, type PlanSection } from "@/lib/timetable/schema";

export type LoadImportPool = (
  codes: string[],
  term: { year: number; sem: number },
) => Promise<{ pool: DiscoveryPool; primaryByCode: Map<string, string> }>;

const IMPORT_TIMEOUT_MS = 10_000;

const defaultLoad: LoadImportPool = (codes, term) =>
  loadSectionPoolForCodes(codes, term, AbortSignal.timeout(IMPORT_TIMEOUT_MS));

const readCredits = (value: string | null) => {
  if (value === null) return undefined;
  const credits = Number(value);
  return Number.isFinite(credits) ? credits : undefined;
};

export async function resolveImportPairs(
  pairs: ImportPair[],
  term: { year: number; sem: number },
  load: LoadImportPool = defaultLoad,
): Promise<ImportResolution> {
  const normalized = pairs.map((pair) => ({
    courseCode: normalizeCourseCode(pair.courseCode),
    section: normalizeSection(pair.section),
  }));
  const codes = [...new Set(normalized.map((pair) => pair.courseCode))];
  const { pool, primaryByCode } = await load(codes, term);

  const candidates = new Map(
    buildSectionCandidates(pool).map((candidate) => [candidate.label, candidate]),
  );
  const courseByCode = new Map(pool.courses.map((course) => [course.courseCode, course]));

  const resolved: PlanSection[] = [];
  const notOffered: ImportPair[] = [];
  const duplicates: ImportPair[] = [];
  const takenCourses = new Set<string>();

  for (const pair of normalized) {
    const primary = primaryByCode.get(pair.courseCode) ?? pair.courseCode;
    if (takenCourses.has(primary)) {
      duplicates.push(pair);
      continue;
    }
    const candidate = candidates.get(`${primary}-${pair.section}`);
    if (!candidate) {
      notOffered.push(pair);
      continue;
    }
    takenCourses.add(primary);
    const course = courseByCode.get(primary);
    resolved.push({
      ...candidate.planSection,
      courseTitle: course?.titleEn || undefined,
      credits: readCredits(course?.credits ?? null),
    });
  }

  return {
    term,
    resolved,
    notOffered,
    duplicates,
    noMeetingTimes: resolved.filter((section) => section.schedules.length === 0).map(sectionLabel),
  };
}