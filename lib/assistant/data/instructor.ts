import { resolveStoredInstructorName } from "@/lib/database/resolve-instructor-name";
import { pickBestProfRow } from "@/lib/database/prof-merge";
import type { ProfWithCourseRow } from "@/lib/database/types";
import { McpToolError } from "@/lib/mcp/errors";
import type { GetInstructorOutput, InstructorCourseSummary } from "@/lib/mcp/schemas";
import { absoluteUrl, buildCoursePath, buildReviewPath } from "@/lib/site";
import supabaseServer from "@/lib/supabase/server";

import type { GetInstructorToolInput } from "../tool-schemas";

const PROF_COURSE_TABLE = "prof_with_course";
const PROF_COURSE_COLUMNS =
  "course_id, prof_id, result, grade, hard, reward, attendance, comments, is_offered";

const SORT_COLUMNS = {
  code: "course_id",
  result: "result",
  ease: "hard",
  commentCount: "comments",
} as const;

function hasRestrictiveFilters(input: GetInstructorToolInput): boolean {
  return (
    input.minResult !== undefined ||
    input.minEase !== undefined ||
    input.minCommentCount !== undefined ||
    input.offeredOnly === true
  );
}

function readText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
}

function readNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function readCount(value: unknown): number {
  const num = readNumber(value);
  return num === null ? 0 : Math.max(0, Math.trunc(num));
}

function readFlag(value: unknown): boolean {
  return value === true || Number(value) === 1;
}

function toRows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is Record<string, unknown> =>
      entry !== null && typeof entry === "object" && !Array.isArray(entry),
  );
}

function projectCourse(
  row: ProfWithCourseRow,
  instructor: string,
): InstructorCourseSummary | null {
  const code = readText(row.course_id);
  if (!code) return null;

  const courseCode = code.toUpperCase();

  return {
    courseCode,
    commentCount: readCount(row.comments),
    result: readNumber(row.result),
    attendance: readNumber(row.attendance),
    grade: readNumber(row.grade),
    difficulty: readNumber(row.hard),
    reward: readNumber(row.reward),
    isOffered: readFlag(row.is_offered),
    courseUrl: absoluteUrl(buildCoursePath(courseCode)),
    reviewUrl: absoluteUrl(buildReviewPath(courseCode, instructor)),
  };
}

async function primaryByEquivalent(signal: AbortSignal): Promise<Map<string, string>> {
  const { data, error } = await supabaseServer
    .from("course_equivalences")
    .select("primary_code,equivalent_code")
    .abortSignal(signal);

  if (error) throw new McpToolError("temporarily_unavailable");

  const map = new Map<string, string>();
  for (const row of toRows(data)) {
    const equivalent = readText(row.equivalent_code)?.toUpperCase();
    const primary = readText(row.primary_code)?.toUpperCase();
    if (equivalent && primary) {
      map.set(equivalent, primary);
    }
  }
  return map;
}

function mergeInstructorRows(
  rows: ProfWithCourseRow[],
  equivalences: Map<string, string>,
): ProfWithCourseRow[] {
  const byPrimary = new Map<string, ProfWithCourseRow[]>();

  for (const row of rows) {
    const raw = String(row.course_id ?? "").trim().toUpperCase();
    if (!raw) continue;
    const primary = equivalences.get(raw) ?? raw;
    const bucket = byPrimary.get(primary) ?? [];
    bucket.push(row);
    byPrimary.set(primary, bucket);
  }

  return [...byPrimary.entries()].map(([primary, bucket]) => pickBestProfRow(bucket, primary));
}

function filterRows(rows: ProfWithCourseRow[], input: GetInstructorToolInput): ProfWithCourseRow[] {
  return rows.filter((row) => {
    if (input.minResult !== undefined && readNumber(row.result) !== null && readNumber(row.result)! < input.minResult) {
      return false;
    }
    if (input.minEase !== undefined && readNumber(row.hard) !== null && readNumber(row.hard)! < input.minEase) {
      return false;
    }
    if (input.minCommentCount !== undefined && readCount(row.comments) < input.minCommentCount) {
      return false;
    }
    if (input.offeredOnly === true && !readFlag(row.is_offered)) {
      return false;
    }
    return true;
  });
}

function sortRows(rows: ProfWithCourseRow[], input: GetInstructorToolInput): ProfWithCourseRow[] {
  const column = SORT_COLUMNS[input.sortBy];
  const asc = input.sortOrder === "asc";

  return [...rows].sort((left, right) => {
    const byOffered = Number(readFlag(right.is_offered)) - Number(readFlag(left.is_offered));
    if (byOffered !== 0) return byOffered;

    const leftValue = left[column as keyof ProfWithCourseRow];
    const rightValue = right[column as keyof ProfWithCourseRow];
    if (typeof leftValue === "number" && typeof rightValue === "number" && leftValue !== rightValue) {
      return asc ? leftValue - rightValue : rightValue - leftValue;
    }
    return String(left.course_id).localeCompare(String(right.course_id));
  });
}

/**
 * Instructor course list with the assistant-only rating/difficulty/review
 * filters and sorting. The public MCP tool keeps its simpler fixed ordering.
 */
export async function getInstructorForAssistant(
  input: GetInstructorToolInput,
  signal: AbortSignal,
): Promise<GetInstructorOutput> {
  const offset = (input.page - 1) * input.limit;

  let storedName: string | null;
  try {
    storedName = await resolveStoredInstructorName(input.name, signal);
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new McpToolError("temporarily_unavailable");
  }

  if (!storedName) {
    throw new McpToolError("not_found");
  }
  const instructorName = storedName;

  const { data, error } = await supabaseServer
    .from(PROF_COURSE_TABLE)
    .select(PROF_COURSE_COLUMNS)
    .eq("prof_id", instructorName)
    .abortSignal(signal);

  if (error) throw new McpToolError("temporarily_unavailable");

  const rawRows = (toRows(data) ?? []) as ProfWithCourseRow[];
  if (rawRows.length === 0) {
    throw new McpToolError("not_found");
  }

  const equivalences = await primaryByEquivalent(signal);
  const merged = mergeInstructorRows(rawRows, equivalences);
  const filtered = filterRows(merged, input);
  const sorted = sortRows(filtered, input);
  const totalCount = sorted.length;

  if (totalCount === 0) {
    if (hasRestrictiveFilters(input)) {
      return {
        name: instructorName,
        page: input.page,
        totalCount: 0,
        hasMore: false,
        courses: [],
      };
    }
    throw new McpToolError("not_found");
  }

  const pageRows = sorted.slice(offset, offset + input.limit);
  const courses = pageRows
    .map((row) => projectCourse(row, instructorName))
    .filter((course): course is InstructorCourseSummary => course !== null);

  return {
    name: instructorName,
    page: input.page,
    totalCount,
    hasMore: input.page * input.limit < totalCount,
    courses,
  };
}