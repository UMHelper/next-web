import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => unknown) => fn }));

const REQUIRED_ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY"] as const;

function readLocalEnv(names: readonly string[]): Record<string, string> {
  const files = [".env.preview.local", ".env.local"].map((name) => path.join(process.cwd(), name));
  const values: Record<string, string> = {};
  for (const file of files) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (match && names.includes(match[1]) && !values[match[1]]) {
        values[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
      }
    }
  }
  return values;
}

for (const [name, value] of Object.entries(readLocalEnv(REQUIRED_ENV))) {
  if (value) process.env[name] = value;
}

const enabled = process.env.COURSE_IDENTITY_REAL_DATA === "1";
const hasCredentials = REQUIRED_ENV.every((name) => Boolean(process.env[name]?.trim()));

/**
 * Opt-in identity regression against preview data:
 * COURSE_IDENTITY_REAL_DATA=1 npx vitest run --config vitest.eval.config.ts evals/assistant/course-identity-real-data.eval.ts
 */
describe.skipIf(!enabled)("assistant course identity real-data regression", () => {
  it.skipIf(!hasCredentials)("keeps discovery, catalog, instructor, and reviews aligned for renamed CISC courses", async () => {
    const { readAppConfig } = await import("@/lib/config/app-config-core");
    const supabase = (await import("@/lib/supabase/server")).default;
    const { runDiscoverCourseCandidates } = await import("@/lib/assistant/discovery/discover");
    const discoveryData = await import("@/lib/assistant/data/discovery");
    const { searchCatalogForAssistant } = await import("@/lib/assistant/data/search-catalog");
    const { getInstructorForAssistant } = await import("@/lib/assistant/data/instructor");
    const { getCourse } = await import("@/lib/mcp/data/get-course");
    const { getCourseReviews } = await import("@/lib/mcp/data/get-course-reviews");
    const signal = AbortSignal.timeout(60_000);

    const appConfig = await readAppConfig(supabase);
    const term = { year: appConfig.currentYear, sem: appConfig.currentSem };
    const deps = {
      loadCatalogTerm: async () => term,
      loadPool: discoveryData.loadDiscoveryPool,
      loadReviews: discoveryData.loadReviewTexts,
    };
    const timetable = {
      status: "ready" as const,
      plan: { name: "Identity eval", year: term.year, sem: term.sem, sections: [] },
      currentTerm: term,
      otherPlansThisTerm: 0,
      localOnly: false,
      truncated: false,
      version: "eval",
    };

    const ciscRaw = await runDiscoverCourseCandidates(
      timetable,
      { scope: { codePrefix: "CISC" }, limit: 8 },
      deps,
      signal,
    );
    expect(ciscRaw).not.toMatchObject({ error: expect.anything() });
    if ("error" in ciscRaw) return;
    expect(ciscRaw.candidates.length).toBeGreaterThan(0);
    expect(ciscRaw.examined.courses).toBeGreaterThan(0);
    expect(ciscRaw.candidates.some((candidate) => candidate.courseCode.startsWith("CSCI"))).toBe(true);

    const csciRaw = await runDiscoverCourseCandidates(
      timetable,
      { scope: { codePrefix: "CSCI2" }, limit: 8 },
      deps,
      signal,
    );
    expect(csciRaw).not.toMatchObject({ error: expect.anything() });
    if ("error" in csciRaw) return;

    const csci2005 = csciRaw.candidates.find(
      (candidate) =>
        candidate.courseCode === "CSCI2005" &&
        candidate.instructors.some((instructor) => instructor.name === "XU HUANLE"),
    );
    expect(csci2005).toBeTruthy();

    const courseOverview = await getCourse({ code: "CSCI2005", page: 1 });
    const instructorRow = courseOverview.instructors.find((row) => row.name === "XU HUANLE");
    expect(instructorRow).toBeTruthy();

    const discoveryReviews =
      csci2005!.reviewEvidence?.reviewCount ??
      csci2005!.instructors.find((row) => row.name === "XU HUANLE")?.reviews ??
      0;
    expect(discoveryReviews).toBeGreaterThan(0);
    expect(discoveryReviews).toBe(instructorRow!.commentCount);

    const catalog = await searchCatalogForAssistant(
      {
        type: "course",
        query: "CISC",
        searchIn: "code_title",
        offeredOnly: true,
        sortBy: "code",
        sortOrder: "asc",
        limit: 20,
        page: 1,
      },
      signal,
    );
    expect(catalog.type).toBe("course");
    if (catalog.type === "course") {
      expect(catalog.results.some((row) => row.courseCode === "CSCI2005")).toBe(true);
    }

  const instructorCourses = await getInstructorForAssistant(
      { name: "XU HUANLE", sortBy: "code", sortOrder: "asc", limit: 50, page: 1 },
      signal,
    );
    const xuOperatingSystems = instructorCourses.courses.filter(
      (course) => course.courseCode === "CSCI2005" || course.courseCode === "CISC2005",
    );
    expect(xuOperatingSystems).toHaveLength(1);
    expect(xuOperatingSystems[0]?.courseCode).toBe("CSCI2005");
    expect(xuOperatingSystems[0]?.commentCount).toBeGreaterThan(0);

    const oldCodeReviews = await getCourseReviews(
      { code: "CISC2005", instructor: "XU HUANLE", page: 1, limit: 10 },
      signal,
    );
    const primaryReviews = await getCourseReviews(
      { code: "CSCI2005", instructor: "XU HUANLE", page: 1, limit: 10 },
      signal,
    );
    expect(oldCodeReviews.reviews.length).toBeGreaterThan(0);
    expect(primaryReviews.reviews.length).toBeGreaterThan(0);
    expect(oldCodeReviews.courseCode).toBe("CISC2005");
    expect(primaryReviews.courseCode).toBe("CSCI2005");

    const { data: dualRows } = await supabase
      .from("prof_with_course")
      .select("course_id,comments")
      .in("course_id", ["CISC2005", "CSCI2005"])
      .eq("prof_id", "XU HUANLE");
    const dualWithReviews =
      dualRows?.filter((row) => Number(row.comments) > 0).length ?? 0;
    // eslint-disable-next-line no-console -- real-data evidence for Batch A
    console.info("[course-identity] dual review-bearing rows for CSCI2005/XU:", dualWithReviews);

    const { data: offeredRenamed } = await supabase
      .from("course_equivalences")
      .select("primary_code,equivalent_code");
    const primaries = new Set((offeredRenamed ?? []).map((row) => String(row.primary_code)));
    let pairsWithReviewsOnBothRows = 0;
    for (const primary of primaries) {
      const group = (offeredRenamed ?? []).filter((row) => row.primary_code === primary);
      const codes = [primary, ...group.map((row) => String(row.equivalent_code))];
      const { data: rows } = await supabase
        .from("prof_with_course")
        .select("course_id,comments,prof_id")
        .in("course_id", codes);
      const byProf = new Map<string, Set<string>>();
      for (const row of rows ?? []) {
        const prof = String(row.prof_id);
        const withReviews = Number(row.comments) > 0 ? String(row.course_id) : null;
        if (!withReviews) continue;
        const bucket = byProf.get(prof) ?? new Set();
        bucket.add(withReviews);
        byProf.set(prof, bucket);
      }
      for (const codesWithReviews of byProf.values()) {
        if (codesWithReviews.size > 1) pairsWithReviewsOnBothRows += 1;
      }
    }
    // eslint-disable-next-line no-console -- real-data evidence for Batch A
    console.info("[course-identity] instructor pairs with reviews on multiple codes:", pairsWithReviewsOnBothRows);
    expect(pairsWithReviewsOnBothRows).toBe(0);
  });
});