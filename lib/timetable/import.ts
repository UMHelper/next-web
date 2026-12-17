import { z } from "zod";

import { TIMETABLE_LIMITS, type PlanSection } from "@/lib/timetable/schema";

export type ImportPair = { courseCode: string; section: string };

export type ImportExtraction = { pairs: ImportPair[]; codesWithoutSection: string[] };

export type ImportResolution = {
  term: { year: number; sem: number };
  resolved: PlanSection[];
  notOffered: ImportPair[];
  duplicates: ImportPair[];
  noMeetingTimes: string[];
};

export const importPairSchema = z
  .object({
    courseCode: z.string().regex(/^[A-Z]{4}[0-9]{3,4}$/),
    section: z.string().regex(/^[0-9]{3}$/),
  })
  .strict();

export const importRequestSchema = z
  .object({
    pairs: z.array(importPairSchema).min(1).max(TIMETABLE_LIMITS.maxSections),
  })
  .strict();

// The pattern from UM_Course_Timetable_Helper `match_course()`: a course code,
// optional `/NNN` groups, then an optional `(NNN)` section.
const COURSE_PATTERN = /([A-Za-z]{4}[0-9]{3,4})((?:\/[0-9]{3})*) ?(?:\(([0-9]{3})\))?/g;

// Only the class timetable heading counts: SI WEB can also show last semester's exam timetable.
const CLASS_TERM_PATTERN = /Class Timetable \((1st|2nd) Semester of Academic Year ([0-9]{4})\/[0-9]{4}\)/i;

export function extractImportTerm(text: string): { year: number; sem: 1 | 2 } | null {
  const match = CLASS_TERM_PATTERN.exec(text);
  if (!match) return null;
  return { year: Number(match[2]), sem: match[1].toLowerCase() === "1st" ? 1 : 2 };
}

export function extractImportPairs(text: string): ImportExtraction {
  const pairs: ImportPair[] = [];
  const seen = new Set<string>();
  const withoutSection = new Set<string>();
  const pattern = new RegExp(COURSE_PATTERN.source, "g");

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const courseCode = match[1].toUpperCase();
    const slashSections = (match[2] ?? "").split("/").filter(Boolean);
    const section = match[3] ?? slashSections[slashSections.length - 1];
    if (!section) {
      withoutSection.add(courseCode);
      continue;
    }
    const key = `${courseCode}-${section}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push({ courseCode, section });
  }

  const pairedCodes = new Set(pairs.map((pair) => pair.courseCode));
  return {
    pairs,
    codesWithoutSection: [...withoutSection].filter((code) => !pairedCodes.has(code)),
  };
}