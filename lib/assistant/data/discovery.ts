import { topicScore } from "@/lib/assistant/discovery/rank";
import { buildTopicSearchTerms, filterCoursesByTopicMatch } from "@/lib/assistant/discovery/topic-match";
import type { DiscoveryScope } from "@/lib/assistant/discovery/schema";
import {
  REVIEW_ROWS_PER_INSTRUCTOR,
  type DiscoveryPool,
  type PoolCourse,
  type PoolInstructorRow,
  type PoolOffer,
  type ReviewTextRow,
} from "@/lib/assistant/discovery/pool";
import { McpToolError } from "@/lib/mcp/errors";
import supabaseServer from "@/lib/supabase/server";

import { readEquivalentPrefixPrimaries, resolveExcludeCodesToPrimaries } from "./equivalent-prefix";
import { sanitizeSearchTerm } from "./search-catalog";

export const MAX_POOL_COURSES = 150;
export const IN_CHUNK = 200;
export const MAX_CATALOG_TOPIC_SCAN = 600;
export const MAX_OFFER_ROWS = 8000;

import type { SupabaseLike } from "./equivalent-prefix";

export type { SupabaseLike } from "./equivalent-prefix";

const CATALOG_COLUMNS_BASE =
  "New_code,courseTitleEng,courseTitleChi,Offering_Unit,Offering_Department,Credits,courseType,suggestedYearOfStudy,equivalent_codes";
const CATALOG_COLUMNS_WITH_TOPICS = `${CATALOG_COLUMNS_BASE},courseDescription,ilo`;
const TOPIC_FIELDS = ["courseTitleEng", "courseTitleChi", "courseDescription", "ilo"] as const;
const PWC_COLUMNS = "id,course_id,prof_id,comments,result,grade,hard,reward";
const OFFER_COLUMNS = "course_id,section,schedule(time_location(date,times,location))";

function readText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
}

function readNumber(value: unknown): number {
  if (value === null || value === undefined || value === "") return 0;
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function readNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function readCount(value: unknown): number {
  const num = readNullableNumber(value);
  return num === null ? 0 : Math.max(0, Math.trunc(num));
}

function readCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim().toUpperCase())
    .filter(Boolean);
}

function toRows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is Record<string, unknown> =>
      entry !== null && typeof entry === "object" && !Array.isArray(entry),
  );
}

function creditVariants(value: number): string[] {
  return [String(value), value.toFixed(1), value.toFixed(2)];
}

function buildTopicOr(topics: string[]): string {
  const parts: string[] = [];
  for (const term of buildTopicSearchTerms(topics)) {
    const sanitized = sanitizeSearchTerm(term);
    if (!sanitized) continue;
    for (const field of TOPIC_FIELDS) {
      parts.push(`${field}.ilike.%${sanitized}%`);
    }
  }
  return parts.join(",");
}

function chunkValues<T>(values: T[], size: number): T[][] {
  if (values.length === 0) return [];
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

function projectPoolCourse(row: Record<string, unknown>, includeTopicBody: boolean): PoolCourse | null {
  const code = readText(row.New_code);
  if (!code) return null;

  const description = readText(row.courseDescription);
  const ilo = readText(row.ilo);

  return {
    courseCode: code.toUpperCase(),
    titleEn: readText(row.courseTitleEng) ?? "",
    titleZh: readText(row.courseTitleChi) ?? "",
    credits: readText(row.Credits),
    courseType: readText(row.courseType),
    suggestedYear: readNullableNumber(row.suggestedYearOfStudy),
    faculty: readText(row.Offering_Unit) ?? "",
    department: readText(row.Offering_Department) ?? "",
    aka: readCodes(row.equivalent_codes),
    topicTitle: "",
    topicBody: includeTopicBody ? [description, ilo].filter(Boolean).join(" ") : "",
  };
}

function buildCodeToPrimary(courses: PoolCourse[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const course of courses) {
    map.set(course.courseCode, course.courseCode);
    for (const aka of course.aka) {
      map.set(aka, course.courseCode);
    }
  }
  return map;
}

function collectLookupCodes(courses: PoolCourse[]): string[] {
  const codes = new Set<string>();
  for (const course of courses) {
    codes.add(course.courseCode);
    for (const aka of course.aka) {
      codes.add(aka);
    }
  }
  return [...codes];
}

export type DiscoveryCatalogScope = DiscoveryScope & {
  equivalentPrefixPrimaries?: string[];
  excludePrimaryCodes?: string[];
};

function applyCatalogFilters(builder: any, scope: DiscoveryCatalogScope): any {
  let next = builder.eq("Is_Offered", 1);

  if (scope.courseType) next = next.eq("courseType", scope.courseType);
  if (scope.codePrefix) {
    const prefix = scope.codePrefix;
    const extras = scope.equivalentPrefixPrimaries ?? [];
    if (extras.length === 0) {
      next = next.ilike("New_code", `${prefix}%`);
    } else {
      const quoted = extras.map((code) => `"${code}"`).join(",");
      next = next.or(`New_code.ilike.${prefix}%,New_code.in.(${quoted})`);
    }
  }
  if (scope.faculty) next = next.eq("Offering_Unit", scope.faculty);
  if (scope.department) next = next.eq("Offering_Department", scope.department);
  if (scope.maxSuggestedYear !== undefined) {
    next = next.lte("suggestedYearOfStudy", scope.maxSuggestedYear);
  }
  if (scope.credits !== undefined) {
    next = next.in("Credits", creditVariants(scope.credits));
  }
  if (scope.topics?.length) {
    const orFilter = buildTopicOr(scope.topics);
    if (orFilter) next = next.or(orFilter);
  }
  if (scope.excludePrimaryCodes?.length) {
    const quoted = scope.excludePrimaryCodes.map((code) => `"${code}"`).join(",");
    next = next.not("New_code", "in", `(${quoted})`);
  } else if (scope.excludeCodes?.length) {
    const quoted = scope.excludeCodes.map((code) => `"${code}"`).join(",");
    next = next.not("New_code", "in", `(${quoted})`);
  }

  return next;
}

function mergePoolInstructorRows(
  rows: PoolInstructorRow[],
  courses: PoolCourse[],
): { instructorRows: PoolInstructorRow[]; pwcRemap: Map<number, number> } {
  const codeToPrimary = buildCodeToPrimary(courses);
  const byInstructor = new Map<string, PoolInstructorRow[]>();

  for (const row of rows) {
    const primary = codeToPrimary.get(row.courseCode) ?? row.courseCode;
    const key = `${primary}\0${row.instructor}`;
    const bucket = byInstructor.get(key) ?? [];
    bucket.push(row);
    byInstructor.set(key, bucket);
  }

  const instructorRows: PoolInstructorRow[] = [];
  const pwcRemap = new Map<number, number>();

  for (const bucket of byInstructor.values()) {
    const best = [...bucket].sort((left, right) => {
      const byReviews = right.reviews - left.reviews;
      if (byReviews !== 0) return byReviews;
      return right.pwcId - left.pwcId;
    })[0]!;
    const primary = codeToPrimary.get(best.courseCode) ?? best.courseCode;
    for (const row of bucket) {
      pwcRemap.set(row.pwcId, best.pwcId);
    }
    instructorRows.push({ ...best, courseCode: primary });
  }

  return { instructorRows, pwcRemap };
}

function remapOfferPwcIds(offers: PoolOffer[], pwcRemap: Map<number, number>): PoolOffer[] {
  if (pwcRemap.size === 0) return offers;
  return offers.map((offer) => {
    const mapped = pwcRemap.get(offer.pwcId);
    return mapped !== undefined && mapped !== offer.pwcId ? { ...offer, pwcId: mapped } : offer;
  });
}

async function catalogScopeForLoad(
  scope: DiscoveryScope,
  signal: AbortSignal,
  client: SupabaseLike,
): Promise<DiscoveryCatalogScope> {
  const next: DiscoveryCatalogScope = { ...scope };
  if (scope.codePrefix) {
    next.equivalentPrefixPrimaries = await readEquivalentPrefixPrimaries(scope.codePrefix, signal, client);
  }
  if (scope.excludeCodes?.length) {
    next.excludePrimaryCodes = await resolveExcludeCodesToPrimaries(scope.excludeCodes, signal, client);
    next.excludeCodes = undefined;
  }
  return next;
}

function projectInstructorRow(
  row: Record<string, unknown>,
  codeToPrimary: Map<string, string>,
): PoolInstructorRow | null {
  const pwcId = readCount(row.id);
  if (pwcId <= 0) return null;

  const rawCode = readText(row.course_id)?.toUpperCase();
  if (!rawCode) return null;

  const courseCode = codeToPrimary.get(rawCode) ?? rawCode;
  const instructor = readText(row.prof_id);
  if (!instructor) return null;

  return {
    pwcId,
    courseCode,
    instructor,
    reviews: readCount(row.comments),
    result: readNumber(row.result),
    grade: readNumber(row.grade),
    difficulty: readNumber(row.hard),
    reward: readNullableNumber(row.reward),
  };
}

function projectOffer(row: Record<string, unknown>): PoolOffer | null {
  const pwcId = readCount(row.course_id);
  const section = readText(row.section);
  if (pwcId <= 0 || !section) return null;

  const meetings: PoolOffer["meetings"] = [];
  for (const scheduleRow of toRows(row.schedule)) {
    // PostgREST embeds a many-to-one relation as a single object, not an array.
    const embedded = scheduleRow.time_location;
    for (const locationRow of toRows(Array.isArray(embedded) ? embedded : [embedded])) {
      meetings.push({
        date: locationRow.date,
        times: locationRow.times,
        location: locationRow.location,
      });
    }
  }

  return { pwcId, section, meetings };
}

async function readCatalogPage(
  scope: DiscoveryCatalogScope,
  signal: AbortSignal,
  client: SupabaseLike,
  range: { from: number; to: number },
  includeTopics: boolean,
): Promise<{ rows: PoolCourse[]; totalMatchingCourses: number }> {
  const columns = includeTopics ? CATALOG_COLUMNS_WITH_TOPICS : CATALOG_COLUMNS_BASE;
  const builder = await applyCatalogFilters(client.from("course_catalog").select(columns, { count: "exact" }), scope)
    .order("New_code", { ascending: true })
    .range(range.from, range.to)
    .abortSignal(signal);

  if (builder.error) throw new McpToolError("temporarily_unavailable");

  const totalMatchingCourses =
    typeof builder.count === "number" && builder.count >= 0 ? builder.count : toRows(builder.data).length;
  const rows = toRows(builder.data)
    .map((row) => projectPoolCourse(row, includeTopics))
    .filter((course): course is PoolCourse => course !== null);

  return { rows, totalMatchingCourses };
}

async function readCatalog(
  scope: DiscoveryCatalogScope,
  signal: AbortSignal,
  client: SupabaseLike,
): Promise<{
  courses: PoolCourse[];
  totalMatchingCourses: number;
  truncated: boolean;
  topicFallback: boolean;
  topicTier: 1 | 2 | 3 | null;
}> {
  const includeTopics = Boolean(scope.topics?.length);
  const topics = scope.topics ?? [];
  let topicFallback = false;
  let topicTier: 1 | 2 | 3 | null = null;

  const first = await readCatalogPage(scope, signal, client, { from: 0, to: MAX_POOL_COURSES - 1 }, includeTopics);
  let totalMatchingCourses = first.totalMatchingCourses;
  let courses = first.rows;

  if (includeTopics && topics.length > 0 && totalMatchingCourses > MAX_POOL_COURSES) {
    const scanLimit = Math.min(totalMatchingCourses, MAX_CATALOG_TOPIC_SCAN);
    const scanned: PoolCourse[] = [...courses];
    for (let from = MAX_POOL_COURSES; from < scanLimit; from += MAX_POOL_COURSES) {
      const page = await readCatalogPage(
        scope,
        signal,
        client,
        { from, to: Math.min(from + MAX_POOL_COURSES - 1, scanLimit - 1) },
        includeTopics,
      );
      scanned.push(...page.rows);
      totalMatchingCourses = page.totalMatchingCourses;
    }
    courses = scanned;
  }

  if (includeTopics && topics.length > 0) {
    const filtered = filterCoursesByTopicMatch(courses, topics);
    courses = filtered.courses;
    topicFallback = filtered.topicFallback;
    topicTier = filtered.topicTier;
    courses = courses
      .sort((left, right) => {
        const scoreDelta = topicScore(right, topics) - topicScore(left, topics);
        if (scoreDelta !== 0) return scoreDelta;
        return left.courseCode.localeCompare(right.courseCode);
      })
      .slice(0, MAX_POOL_COURSES);
  }

  return {
    courses,
    totalMatchingCourses,
    truncated: totalMatchingCourses > courses.length,
    topicFallback,
    topicTier,
  };
}

async function readInstructorRows(
  courses: PoolCourse[],
  signal: AbortSignal,
  client: SupabaseLike,
): Promise<PoolInstructorRow[]> {
  const lookupCodes = collectLookupCodes(courses);
  if (lookupCodes.length === 0) return [];

  const codeToPrimary = buildCodeToPrimary(courses);
  const rows: PoolInstructorRow[] = [];

  for (const chunk of chunkValues(lookupCodes, IN_CHUNK)) {
    const builder = await client
      .from("prof_with_course")
      .select(PWC_COLUMNS)
      .in("course_id", chunk)
      .abortSignal(signal);

    if (builder.error) throw new McpToolError("temporarily_unavailable");

    for (const row of toRows(builder.data)) {
      const projected = projectInstructorRow(row, codeToPrimary);
      if (projected) rows.push(projected);
    }
  }

  return rows;
}

async function readOffers(
  pwcIds: number[],
  term: { year: number; sem: number },
  signal: AbortSignal,
  client: SupabaseLike,
): Promise<PoolOffer[]> {
  if (pwcIds.length === 0) return [];

  const offers: PoolOffer[] = [];
  for (const chunk of chunkValues(pwcIds, IN_CHUNK)) {
    const builder = await client
      .from("offer")
      .select(OFFER_COLUMNS)
      .eq("year", term.year)
      .eq("sem", term.sem)
      .in("course_id", chunk)
      .abortSignal(signal);

    if (builder.error) throw new McpToolError("temporarily_unavailable");

    for (const row of toRows(builder.data)) {
      if (offers.length >= MAX_OFFER_ROWS) {
        return offers;
      }
      const projected = projectOffer(row);
      if (projected) offers.push(projected);
    }
  }

  return offers;
}

export async function loadSectionPoolForCodes(
  codes: string[],
  term: { year: number; sem: number },
  signal: AbortSignal,
  client: SupabaseLike = supabaseServer,
): Promise<{ pool: DiscoveryPool; primaryByCode: Map<string, string> }> {
  const requested = [...new Set(codes.map((code) => code.trim().toUpperCase()).filter(Boolean))];
  const primaryByCode = new Map<string, string>(requested.map((code) => [code, code]));
  const emptyPool: DiscoveryPool = {
    term,
    totalMatchingCourses: 0,
    truncated: false,
    excludedCodesMatched: 0,
    offersTruncated: false,
    courses: [],
    instructorRows: [],
    offers: [],
  };
  if (requested.length === 0) return { pool: emptyPool, primaryByCode };

  const equivalences = await client
    .from("course_equivalences")
    .select("primary_code,equivalent_code")
    .in("equivalent_code", requested)
    .order("primary_code", { ascending: true })
    .abortSignal(signal);
  if (equivalences.error) throw new McpToolError("temporarily_unavailable");
  for (const row of toRows(equivalences.data)) {
    const equivalent = readText(row.equivalent_code)?.toUpperCase();
    const primary = readText(row.primary_code)?.toUpperCase();
    if (equivalent && primary && primaryByCode.get(equivalent) === equivalent) {
      primaryByCode.set(equivalent, primary);
    }
  }

  const primaries = [...new Set(primaryByCode.values())];
  const catalog = await client
    .from("course_catalog")
    .select(CATALOG_COLUMNS_BASE)
    .in("New_code", primaries)
    .abortSignal(signal);
  if (catalog.error) throw new McpToolError("temporarily_unavailable");
  const courses = toRows(catalog.data)
    .map((row) => projectPoolCourse(row, false))
    .filter((course): course is PoolCourse => course !== null);
  if (courses.length === 0) return { pool: emptyPool, primaryByCode };

  const rawInstructorRows = await readInstructorRows(courses, signal, client);
  const { instructorRows, pwcRemap } = mergePoolInstructorRows(rawInstructorRows, courses);
  const rawOffers = await readOffers([...new Set(rawInstructorRows.map((row) => row.pwcId))], term, signal, client);
  const offers = remapOfferPwcIds(rawOffers, pwcRemap);

  return {
    pool: {
      ...emptyPool,
      totalMatchingCourses: courses.length,
      offersTruncated: offers.length >= MAX_OFFER_ROWS,
      courses,
      instructorRows,
      offers,
    },
    primaryByCode,
  };
}

function reviewTextsFromRow(row: Record<string, unknown>): string[] {
  const texts: string[] = [];
  const content = readText(row.content);
  const contentEn = readText(row.content_en);
  if (content) texts.push(content);
  if (contentEn) texts.push(contentEn);
  return texts;
}

export async function loadDiscoveryPool(
  scope: DiscoveryScope,
  term: { year: number; sem: number },
  signal: AbortSignal,
  client: SupabaseLike = supabaseServer,
): Promise<DiscoveryPool> {
  const catalogScope = await catalogScopeForLoad(scope, signal, client);
  let excludedCodesMatched = 0;
  if (scope.excludeCodes?.length) {
    const { courses: withoutExcludeApplied } = await readCatalog(
      { ...catalogScope, excludePrimaryCodes: undefined, excludeCodes: undefined },
      signal,
      client,
    );
    const excludeSet = new Set(catalogScope.excludePrimaryCodes ?? scope.excludeCodes);
    excludedCodesMatched = withoutExcludeApplied.filter((course) => excludeSet.has(course.courseCode)).length;
  }

  const { courses, totalMatchingCourses, truncated, topicFallback, topicTier } = await readCatalog(
    catalogScope,
    signal,
    client,
  );
  if (courses.length === 0) {
    return {
      term,
      totalMatchingCourses,
      truncated: false,
      excludedCodesMatched,
      offersTruncated: false,
      topicFallback,
      topicTier,
      courses: [],
      instructorRows: [],
      offers: [],
    };
  }

  const rawInstructorRows = await readInstructorRows(courses, signal, client);
  const { instructorRows, pwcRemap } = mergePoolInstructorRows(rawInstructorRows, courses);
  const pwcIds = [...new Set(rawInstructorRows.map((row) => row.pwcId))];
  const offersBefore = remapOfferPwcIds(await readOffers(pwcIds, term, signal, client), pwcRemap);
  const offersTruncated = offersBefore.length >= MAX_OFFER_ROWS;

  return {
    term,
    totalMatchingCourses,
    truncated,
    excludedCodesMatched,
    offersTruncated,
    topicFallback,
    topicTier,
    courses,
    instructorRows,
    offers: offersBefore,
  };
}

export async function loadReviewTexts(
  pwcIds: number[],
  signal: AbortSignal,
  client: SupabaseLike = supabaseServer,
): Promise<ReviewTextRow[]> {
  return Promise.all(
    pwcIds.map(async (pwcId) => {
      const builder = await client
        .from("comment")
        .select("content,content_en")
        .eq("course_id", pwcId)
        .is("replyto", null)
        .neq("hidden", 1)
        .order("pub_time", { ascending: false })
        .limit(REVIEW_ROWS_PER_INSTRUCTOR)
        .abortSignal(signal);

      if (builder.error) throw new McpToolError("temporarily_unavailable");

      const texts = toRows(builder.data).flatMap(reviewTextsFromRow);
      return { pwcId, texts };
    }),
  );
}
