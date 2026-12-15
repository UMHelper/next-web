# V3 Plan 2 — Import and Proposals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A student pastes their SI WEB timetable on `/timetable`, sees exactly what would change, chooses Replace / Merge / New plan, and approves; nothing is saved before approval. The same proposal model and card are what the assistant uses in Plan 3.

**Architecture:** Three layers, each usable without the assistant. (1) `lib/timetable/import.ts` extracts course-code/section pairs in the browser; raw text never leaves it. (2) `resolveImportPairs` on the server turns pairs into `PlanSection`s using discovery's existing catalogue loader and section builder, behind `POST /api/timetable/import`. (3) `computeProposal` is a pure diff over the live plan; `ProposalCard` renders it and approves through one new planner write, `setPlanSections`. The card always recomputes against the live plan, so a proposal that has already been applied shows "already matches" and one built on an older plan shows "stale".

**Tech Stack:** Next.js App Router, React, TypeScript, Zod, Vitest + Testing Library, Supabase, Clerk.

**Spec:** [`docs/superpowers/specs/2026-12-12-what2reg-v3-design.md`](../specs/2026-12-12-what2reg-v3-design.md) §5, §6.3–§6.5, §8.1–§8.2, §9.1, §10.

**Depends on:** Plan 1 complete (`WEEKDAYS` with weekends, `buildPlanSection`, `createPlan(name): LocalPlan | null`, `currentTerm` in the planner, `PLANNER_TERM_UNAVAILABLE`).

## Global Constraints

- Raw pasted text is never stored, logged, or sent anywhere. Only `{ courseCode, section }` pairs leave the browser.
- `POST /api/timetable/import` accepts only `{ pairs }` (strict schema), at most 30 pairs, signed-in users only.
- Nothing is written to a plan until the student presses Approve. Approval writes through the planner store (`setPlanSections`), so the existing outbox, `baseRevision`, and 409 handling apply.
- One section per course; at most 30 sections per plan (`TIMETABLE_LIMITS.maxSections`).
- No file under `lib/assistant` or `components/assistant` may call a planner write. `tests/assistant/read-only-planner.test.ts` must keep passing; this plan only adds the new write's name to its forbidden list.
- Commands: tests `npx vitest run <path>`, typecheck `./node_modules/.bin/tsc --noEmit`, lint `npm run lint`. The TypeScript target is ES2017: do not use `String.prototype.matchAll` or `Array.prototype.at`.

## File Map

| File | Responsibility |
|---|---|
| `lib/timetable/import.ts` (create) | Pair types, strict request schema, browser extractor |
| `tests/fixtures/siweb-timetable.ts` (create) | Synthetic paste samples |
| `lib/assistant/data/discovery.ts` (modify) | `loadSectionPoolForCodes`: catalogue, instructors, and this term's offers for given codes |
| `lib/timetable/import-resolve.ts` (create) | Server: pairs → `PlanSection`s, not offered, duplicates, no meeting times |
| `app/api/timetable/import/route.ts` (create) | Authenticated, rate-limited resolve endpoint |
| `lib/timetable/client.ts` (modify) | `resolveImport(pairs)` |
| `lib/rate-limit.ts`, `lib/api-auth.ts` (modify) | Allow the `timetable_import` action |
| `lib/timetable/proposal.ts` (create) | Proposal types and schema, `computeProposal`, `planVersion`, `importProposal` |
| `lib/timetable/store.ts`, `components/timetable/planner-provider.tsx` (modify) | `applySetSections` / `setPlanSections` |
| `components/timetable/proposal-card.tsx` (create) | Diff card with mode switch, approve/reject, sync states |
| `components/timetable/import-dialog.tsx` (create) | Paste dialog on the timetable page |
| `components/timetable/plan-header.tsx`, `app/timetable/page.tsx` (modify) | Place the import button |

---

### Task 1: Browser extractor

**Files:**
- Create: `lib/timetable/import.ts`
- Create: `tests/fixtures/siweb-timetable.ts`
- Test: `tests/timetable-import-extract.test.ts` (create)

**Interfaces:**
- Consumes: `TIMETABLE_LIMITS` from `@/lib/timetable/schema`; `PlanSection` type.
- Produces (used by Tasks 3, 4, 5, 8 and Plan 3's chat paste):

```ts
export type ImportPair = { courseCode: string; section: string };
export type ImportExtraction = { pairs: ImportPair[]; codesWithoutSection: string[] };
export type ImportResolution = {
  term: { year: number; sem: number };
  resolved: PlanSection[];
  notOffered: ImportPair[];
  duplicates: ImportPair[];
  noMeetingTimes: string[];
};
export const importPairSchema: z.ZodType<ImportPair>;
export const importRequestSchema: z.ZodType<{ pairs: ImportPair[] }>;
export function extractImportPairs(text: string): ImportExtraction;
```

- [ ] **Step 1: Create the synthetic samples**

Create `tests/fixtures/siweb-timetable.ts`:

```ts
// Synthetic samples in the format the legacy UM_Course_Timetable_Helper parsed
// (`CODE (SEC)`). Not real student data.
export const SIWEB_TIMETABLE_SAMPLE = [
  "Student Information",
  "Name\tCHAN TAI MAN",
  "Student ID\tDC123456",
  "Programme\tBachelor of Science in Computer Science",
  "Timetable for 2026/2027 Semester 2",
  "Course\tTitle\tDay\tTime\tVenue",
  "CISC3001 (001)\tSoftware Engineering\tMON\t09:00-10:15\tE11-1001",
  "CISC3001 (001)\tSoftware Engineering\tTHU\t09:00-10:15\tE11-1001",
  "GEST1000 (002)\tGlobal Citizenship\tSAT\t09:00-12:00\tE22-3001",
  "ecom1001 (003)\tPrinciples of Economics\tTUE\t14:00-15:15\tE21-2001",
  "Email\tdc123456@um.edu.mo",
].join("\n");

export const SIWEB_SAMPLE_PAIRS = [
  { courseCode: "CISC3001", section: "001" },
  { courseCode: "GEST1000", section: "002" },
  { courseCode: "ECOM1001", section: "003" },
];

export const LEGACY_FORMAT_SAMPLE = [
  "CISC1001/002 (001)",
  "ACCT1000/004",
  "GEST101 (005)",
  "MATH1010",
].join("\n");
```

- [ ] **Step 2: Write the failing extractor tests**

Create `tests/timetable-import-extract.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { extractImportPairs, importRequestSchema } from "@/lib/timetable/import";
import {
  LEGACY_FORMAT_SAMPLE,
  SIWEB_SAMPLE_PAIRS,
  SIWEB_TIMETABLE_SAMPLE,
} from "@/tests/fixtures/siweb-timetable";

describe("extractImportPairs", () => {
  it("keeps only unique code-section pairs from a timetable paste", () => {
    expect(extractImportPairs(SIWEB_TIMETABLE_SAMPLE)).toEqual({
      pairs: SIWEB_SAMPLE_PAIRS,
      codesWithoutSection: [],
    });
  });

  it("drops everything else in the paste", () => {
    const serialized = JSON.stringify(extractImportPairs(SIWEB_TIMETABLE_SAMPLE));
    for (const personal of ["CHAN TAI MAN", "DC123456", "dc123456", "Computer Science", "E11-1001"]) {
      expect(serialized).not.toContain(personal);
    }
  });

  it("reads the legacy formats the old helper accepted", () => {
    expect(extractImportPairs(LEGACY_FORMAT_SAMPLE)).toEqual({
      pairs: [
        { courseCode: "CISC1001", section: "001" },
        { courseCode: "ACCT1000", section: "004" },
        { courseCode: "GEST101", section: "005" },
      ],
      codesWithoutSection: ["MATH1010"],
    });
  });

  it("returns nothing for text without course codes", () => {
    expect(extractImportPairs("hello\nworld")).toEqual({ pairs: [], codesWithoutSection: [] });
  });
});

describe("importRequestSchema", () => {
  it("accepts pairs only", () => {
    expect(
      importRequestSchema.safeParse({ pairs: [{ courseCode: "CISC3001", section: "001" }] }).success,
    ).toBe(true);
    expect(
      importRequestSchema.safeParse({
        pairs: [{ courseCode: "CISC3001", section: "001" }],
        text: "CHAN TAI MAN",
      }).success,
    ).toBe(false);
    expect(
      importRequestSchema.safeParse({
        pairs: [{ courseCode: "CISC3001", section: "001", name: "CHAN" }],
      }).success,
    ).toBe(false);
  });

  it("bounds the request to the plan limit", () => {
    const pairs = Array.from({ length: 31 }, (_, index) => ({
      courseCode: `AAAA${1000 + index}`,
      section: "001",
    }));
    expect(importRequestSchema.safeParse({ pairs }).success).toBe(false);
    expect(importRequestSchema.safeParse({ pairs: [] }).success).toBe(false);
  });
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run tests/timetable-import-extract.test.ts`
Expected: FAIL, module `@/lib/timetable/import` not found.

- [ ] **Step 4: Implement `lib/timetable/import.ts`**

```ts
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
```

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/timetable-import-extract.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/timetable/import.ts tests/fixtures/siweb-timetable.ts tests/timetable-import-extract.test.ts
git commit -m "feat(timetable): extract code-section pairs from an SI WEB paste"
```

---

### Task 2: Load this term's sections for a list of course codes

**Files:**
- Modify: `lib/assistant/data/discovery.ts` (add one exported function after `readOffers`)
- Test: `tests/assistant/discovery-data.test.ts`

**Interfaces:**
- Consumes: the file's existing private helpers `readText`, `toRows`, `projectPoolCourse`, `readInstructorRows`, `readOffers`, and constants `CATALOG_COLUMNS_BASE`, `MAX_OFFER_ROWS`.
- Produces (Task 3 uses it):

```ts
export async function loadSectionPoolForCodes(
  codes: string[],
  term: { year: number; sem: number },
  signal: AbortSignal,
  client?: SupabaseLike,
): Promise<{ pool: DiscoveryPool; primaryByCode: Map<string, string> }>;
```

`primaryByCode` maps every requested code (upper-cased) to its current primary code; codes without an equivalence map to themselves. Throws `McpToolError("temporarily_unavailable")` on any query error.

- [ ] **Step 1: Write the failing tests**

In `tests/assistant/discovery-data.test.ts`, add `loadSectionPoolForCodes` to the import from `@/lib/assistant/data/discovery`, then add at the end of the file:

```ts
describe("loadSectionPoolForCodes", () => {
  it("maps old codes to the current course and loads only this term's offers", async () => {
    const client = createRecordingClient({
      course_equivalences: {
        data: [{ primary_code: "CISC3001", equivalent_code: "CISC3000" }],
        error: null,
      },
      course_catalog: {
        data: [{ ...catalogRow, New_code: "CISC3001", equivalent_codes: ["CISC3000"] }],
        error: null,
      },
      prof_with_course: {
        data: [
          { id: 10, course_id: "CISC3000", prof_id: "CHAN TAI MAN", comments: 1, result: 4, grade: 3, hard: 3, reward: 3 },
        ],
        error: null,
      },
      offer: {
        data: [
          {
            course_id: 10,
            section: "001",
            schedule: [{ time_location: [{ date: "MON", times: "09:00-10:15", location: "E11-1001" }] }],
          },
        ],
        error: null,
      },
    });

    const { pool, primaryByCode } = await loadSectionPoolForCodes(
      ["cisc3000", "GEST1000"],
      { year: 2026, sem: 2 },
      signal,
      client,
    );

    expect(primaryByCode.get("CISC3000")).toBe("CISC3001");
    expect(primaryByCode.get("GEST1000")).toBe("GEST1000");
    expect(pool.courses.map((course) => course.courseCode)).toEqual(["CISC3001"]);
    expect(pool.instructorRows).toEqual([
      expect.objectContaining({ pwcId: 10, courseCode: "CISC3001", instructor: "CHAN TAI MAN" }),
    ]);
    expect(pool.offers).toHaveLength(1);
    expect(client.callsFor("course_equivalences")).toContainEqual({
      method: "in",
      args: ["equivalent_code", ["CISC3000", "GEST1000"]],
    });
    expect(client.callsFor("course_catalog")).toContainEqual({
      method: "in",
      args: ["New_code", ["CISC3001", "GEST1000"]],
    });
    expect(client.callsFor("offer")).toEqual(
      expect.arrayContaining([
        { method: "eq", args: ["year", 2026] },
        { method: "eq", args: ["sem", 2] },
      ]),
    );
  });

  it("makes no queries for an empty list", async () => {
    const client = createRecordingClient({});
    const { pool } = await loadSectionPoolForCodes([], { year: 2026, sem: 2 }, signal, client);
    expect(pool.courses).toEqual([]);
    expect(client.fromTables).toEqual([]);
  });

  it("reports the catalogue as unavailable when a query fails", async () => {
    const client = createRecordingClient({
      course_equivalences: { data: null, error: { message: "boom" } },
    });
    await expect(
      loadSectionPoolForCodes(["CISC3001"], { year: 2026, sem: 2 }, signal, client),
    ).rejects.toBeInstanceOf(McpToolError);
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/assistant/discovery-data.test.ts`
Expected: FAIL, `loadSectionPoolForCodes` is not exported.

- [ ] **Step 3: Implement**

In `lib/assistant/data/discovery.ts`, add after `readOffers`:

```ts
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

  const instructorRows = await readInstructorRows(courses, signal, client);
  const offers = await readOffers([...new Set(instructorRows.map((row) => row.pwcId))], term, signal, client);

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
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/assistant/discovery-data.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/assistant/data/discovery.ts tests/assistant/discovery-data.test.ts
git commit -m "feat(catalog): load this term's sections for a list of course codes"
```

---

### Task 3: Resolve import pairs on the server

**Files:**
- Create: `lib/timetable/import-resolve.ts`
- Test: `tests/timetable-import-resolve.test.ts` (create)

**Interfaces:**
- Consumes: `loadSectionPoolForCodes` (Task 2); `buildSectionCandidates` from `@/lib/assistant/discovery/sections` (which uses Plan 1's `buildPlanSection`); `ImportPair`, `ImportResolution` (Task 1).
- Produces (Task 4 and Plan 3's `propose_timetable_change` call it):

```ts
export type LoadImportPool = (
  codes: string[],
  term: { year: number; sem: number },
) => Promise<{ pool: DiscoveryPool; primaryByCode: Map<string, string> }>;
export async function resolveImportPairs(
  pairs: ImportPair[],
  term: { year: number; sem: number },
  load?: LoadImportPool,
): Promise<ImportResolution>;
```

Rules: pairs are matched by current primary code and section. The first pair of each course wins; later pairs of the same course go to `duplicates`. A pair with no matching offer this term goes to `notOffered`. Resolved sections carry the catalogue title and credits. `noMeetingTimes` lists labels (`CODE-SEC`) of resolved sections with no schedules. Errors from `load` propagate.

- [ ] **Step 1: Write the failing tests**

Create `tests/timetable-import-resolve.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ default: { from: vi.fn() } }));

import { resolveImportPairs, type LoadImportPool } from "@/lib/timetable/import-resolve";
import { offer, pool, poolCourse, pwcRow } from "@/tests/fixtures/discovery-pool";

const term = { year: 2026, sem: 2 };

const load: LoadImportPool = vi.fn(async () => ({
  pool: pool({
    term,
    courses: [
      poolCourse({ courseCode: "CISC3001", titleEn: "Software Engineering", credits: "3", aka: ["CISC3000"] }),
      poolCourse({ courseCode: "GEST1000", titleEn: "Global Citizenship", credits: "3" }),
    ],
    instructorRows: [
      pwcRow({ pwcId: 1, courseCode: "CISC3001", instructor: "CHAN TAI MAN" }),
      pwcRow({ pwcId: 2, courseCode: "GEST1000", instructor: "LEE KA" }),
    ],
    offers: [
      offer(1, "001", ["MON 09:00-10:15 E11-1001", "THU 09:00-10:15 E11-1001"]),
      offer(2, "002", []),
    ],
  }),
  primaryByCode: new Map([
    ["CISC3000", "CISC3001"],
    ["CISC3001", "CISC3001"],
    ["GEST1000", "GEST1000"],
    ["ECON1001", "ECON1001"],
  ]),
}));

describe("resolveImportPairs", () => {
  it("resolves current sections and reports the rest", async () => {
    const result = await resolveImportPairs(
      [
        { courseCode: "CISC3000", section: "001" },
        { courseCode: "GEST1000", section: "002" },
        { courseCode: "ECON1001", section: "003" },
        { courseCode: "CISC3001", section: "002" },
      ],
      term,
      load,
    );

    expect(load).toHaveBeenCalledWith(["CISC3000", "GEST1000", "ECON1001", "CISC3001"], term);
    expect(result.term).toEqual(term);
    expect(result.resolved).toEqual([
      expect.objectContaining({
        key: "CISC3001|CHAN TAI MAN|001",
        courseCode: "CISC3001",
        courseTitle: "Software Engineering",
        credits: 3,
        prof: "CHAN TAI MAN",
        section: "001",
        schedules: [
          { date: "MON", time: "09:00-10:15", location: "E11-1001" },
          { date: "THU", time: "09:00-10:15", location: "E11-1001" },
        ],
      }),
      expect.objectContaining({ key: "GEST1000|LEE KA|002", schedules: [] }),
    ]);
    expect(result.notOffered).toEqual([{ courseCode: "ECON1001", section: "003" }]);
    expect(result.duplicates).toEqual([{ courseCode: "CISC3001", section: "002" }]);
    expect(result.noMeetingTimes).toEqual(["GEST1000-002"]);
  });

  it("propagates an unavailable catalogue", async () => {
    const failing: LoadImportPool = async () => {
      throw new Error("unavailable");
    };
    await expect(
      resolveImportPairs([{ courseCode: "CISC3001", section: "001" }], term, failing),
    ).rejects.toThrow("unavailable");
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/timetable-import-resolve.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `lib/timetable/import-resolve.ts`**

```ts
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
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/timetable-import-resolve.test.ts`
Expected: PASS. If the duplicate pair lands in `notOffered`, check that `takenCourses` is keyed by the primary code, not the pasted code.

- [ ] **Step 5: Commit**

```bash
git add lib/timetable/import-resolve.ts tests/timetable-import-resolve.test.ts
git commit -m "feat(timetable): resolve imported pairs against this term's catalogue"
```

---

### Task 4: `POST /api/timetable/import` and its client

**Files:**
- Create: `app/api/timetable/import/route.ts`
- Modify: `lib/rate-limit.ts:6`, `lib/api-auth.ts:116`
- Modify: `lib/timetable/client.ts` (add `resolveImport`)
- Test: `tests/api/timetable-import.test.ts` (create)

**Interfaces:**
- Consumes: `importRequestSchema`, `ImportPair`, `ImportResolution` (Task 1); `resolveImportPairs` (Task 3); `getAppConfig`.
- Produces:
  - `POST /api/timetable/import` with body `{ pairs }` → `200 ImportResolution`; `401` signed out; `422` invalid body; `429` rate limited (30 per hour); `503` catalogue unavailable.
  - `resolveImport(pairs: ImportPair[]): Promise<ImportResolution>` in `@/lib/timetable/client` (throws `TimetableApiError`).

- [ ] **Step 1: Write the failing route tests**

Create `tests/api/timetable-import.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { authMock, rateMock, resolveMock } = vi.hoisted(() => ({
  authMock: vi.fn(),
  rateMock: vi.fn(),
  resolveMock: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: authMock }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: rateMock }));
vi.mock("@/lib/config/app-config", () => ({
  getAppConfig: vi.fn(async () => ({ currentYear: 2026, currentSem: 2 })),
}));
vi.mock("@/lib/timetable/import-resolve", () => ({ resolveImportPairs: resolveMock }));

import { POST } from "@/app/api/timetable/import/route";

const post = (body: unknown) =>
  POST(
    new Request("http://localhost/api/timetable/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

const pair = { courseCode: "CISC3001", section: "001" };

describe("timetable import API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.mockResolvedValue({ userId: "user_1" });
    rateMock.mockResolvedValue({ allowed: true, remaining: 1, retryAfter: 0 });
    resolveMock.mockResolvedValue({
      term: { year: 2026, sem: 2 },
      resolved: [],
      notOffered: [pair],
      duplicates: [],
      noMeetingTimes: [],
    });
  });

  it("requires sign-in", async () => {
    authMock.mockResolvedValue({ userId: null });
    expect((await post({ pairs: [pair] })).status).toBe(401);
    expect(resolveMock).not.toHaveBeenCalled();
  });

  it("resolves pairs against the app_config term", async () => {
    const response = await post({ pairs: [pair] });
    expect(response.status).toBe(200);
    expect(resolveMock).toHaveBeenCalledWith([pair], { year: 2026, sem: 2 });
    expect(await response.json()).toMatchObject({ notOffered: [pair] });
  });

  it("refuses anything besides pairs", async () => {
    const response = await post({ pairs: [pair], text: "CHAN TAI MAN DC123456" });
    expect(response.status).toBe(422);
    expect(resolveMock).not.toHaveBeenCalled();
  });

  it("refuses more pairs than a plan can hold", async () => {
    const pairs = Array.from({ length: 31 }, (_, index) => ({
      courseCode: `AAAA${1000 + index}`,
      section: "001",
    }));
    expect((await post({ pairs })).status).toBe(422);
  });

  it("rate limits", async () => {
    rateMock.mockResolvedValue({ allowed: false, remaining: 0, retryAfter: 60 });
    expect((await post({ pairs: [pair] })).status).toBe(429);
  });

  it("reports an unavailable catalogue", async () => {
    resolveMock.mockRejectedValue(new Error("down"));
    expect((await post({ pairs: [pair] })).status).toBe(503);
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/api/timetable-import.test.ts`
Expected: FAIL, route module not found.

- [ ] **Step 3: Allow the rate-limit action**

In `lib/rate-limit.ts`, change the `action` union to:

```ts
  action: "comment" | "reply" | "vote" | "report" | "share_read" | "share_write" | "timetable_import" | "mcp" | "agent";
```

In `lib/api-auth.ts`, change `rateLimitKey`'s signature to:

```ts
export function rateLimitKey(
  identity: CommentIdentity,
  action: "comment" | "reply" | "vote" | "report" | "share_read" | "share_write" | "timetable_import",
) {
```

- [ ] **Step 4: Implement the route**

Create `app/api/timetable/import/route.ts`:

```ts
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { rateLimitKey } from "@/lib/api-auth";
import { apiError, readJsonBody } from "@/lib/api-response";
import { getAppConfig } from "@/lib/config/app-config";
import { consumeRateLimit } from "@/lib/rate-limit";
import { importRequestSchema } from "@/lib/timetable/import";
import { resolveImportPairs } from "@/lib/timetable/import-resolve";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return apiError("unauthorized", "Sign in required", 401);

  const rate = await consumeRateLimit({
    key: rateLimitKey({ platform: "web", id: userId }, "timetable_import"),
    action: "timetable_import",
    limit: 30,
  });
  if (!rate.allowed) {
    return apiError("rate_limited", "Too many imports", 429, { retryAfter: rate.retryAfter });
  }

  const body = await readJsonBody(request, 8 * 1024);
  if (!body.ok) return body.response;
  const parsed = importRequestSchema.safeParse(body.data);
  if (!parsed.success) return apiError("invalid_request", "Invalid import request", 422);

  const config = await getAppConfig();
  try {
    const resolution = await resolveImportPairs(parsed.data.pairs, {
      year: config.currentYear,
      sem: config.currentSem,
    });
    return NextResponse.json(resolution);
  } catch (error) {
    console.error("[timetable/import] resolve failed:", error);
    return apiError("temporarily_unavailable", "Course data is unavailable", 503);
  }
}
```

- [ ] **Step 5: Add the client function**

In `lib/timetable/client.ts`, add the import:

```ts
import type { ImportPair, ImportResolution } from "@/lib/timetable/import";
```

and at the end of the file:

```ts
export const resolveImport = (pairs: ImportPair[]): Promise<ImportResolution> =>
  request<ImportResolution>("/api/timetable/import", {
    method: "POST",
    body: JSON.stringify({ pairs }),
  });
```

- [ ] **Step 6: Run the tests and typecheck**

Run: `npx vitest run tests/api/timetable-import.test.ts && ./node_modules/.bin/tsc --noEmit`
Expected: PASS; tsc exits 0.

- [ ] **Step 7: Commit**

```bash
git add app/api/timetable/import/route.ts lib/rate-limit.ts lib/api-auth.ts lib/timetable/client.ts tests/api/timetable-import.test.ts
git commit -m "feat(timetable): add the authenticated import resolve endpoint"
```

---

### Task 5: Proposal model and `computeProposal`

**Files:**
- Create: `lib/timetable/proposal.ts`
- Test: `tests/timetable-proposal.test.ts` (create)

**Interfaces:**
- Consumes: `analyzeTimetable`, `sectionLabel`, `timetableVersion`, `AnalyzedConflict` from `@/lib/timetable/analysis`; `planSectionSchema`, `normalizeCourseCode`, `normalizeSection`, `TIMETABLE_LIMITS` from `@/lib/timetable/schema`; `ImportResolution` (Task 1).
- Produces (Tasks 7–8; Plan 3 embeds `timetableProposalSchema` in the tool result):

```ts
export const IMPORT_MODES: readonly ["replace", "merge", "new_plan"];
export type ImportMode = (typeof IMPORT_MODES)[number];
export const UNRESOLVED_REASONS: readonly ["not_offered", "duplicate_course", "not_found", "not_in_plan"];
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
export const timetableProposalSchema: z.ZodType<TimetableProposal, z.ZodTypeDef, unknown>;
export type ProposalSection = PlanSection & { change: "saved" | "added" | "leaving"; replaces?: string };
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
export type ComputedProposal = ReadyProposal | { status: "too_many_sections"; count: number; limit: number };
export const planVersion: (sections: PlanSection[]) => string;
export function computeProposal(base: PlanSection[], operations: ProposalOperation[], mode?: ImportMode): ComputedProposal;
export function importProposal(resolution: ImportResolution, baseVersion: string): TimetableProposal;
```

Semantics:
- `add` puts a section in; a section of the same course is switched in place (this is also "replace a section"), otherwise it is appended.
- `remove` removes the course.
- `import` with `replace` makes the plan exactly the imported sections; with `merge` it adds them over the current plan, course by course; with `new_plan` the result starts empty and the base plan is untouched, so nothing is "leaving".
- A section in the result with the same course and section number as one in the base is "saved" and keeps the base copy (its instructor spelling and colour).
- Labels are `CODE-SEC`. `changed` is false when nothing is added or leaving.
- More than 30 sections in the result refuses the proposal.

- [ ] **Step 1: Write the failing tests**

Create `tests/timetable-proposal.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import {
  computeProposal,
  importProposal,
  planVersion,
  timetableProposalSchema,
  type ReadyProposal,
} from "@/lib/timetable/proposal";
import { normalizePlanSection, type PlanSection, type Weekday } from "@/lib/timetable/schema";

const section = (code: string, sec: string, date: Weekday, time: string, prof = "CHAN"): PlanSection =>
  normalizePlanSection({ code, prof, section: sec, schedules: [{ date, time, location: "" }] });

const A = section("CISC3001", "001", "MON", "09:00-10:15");
const A2 = section("CISC3001", "002", "TUE", "09:00-10:15");
const B = section("ECON1001", "003", "TUE", "14:00-15:15");
const C = section("GEST1000", "002", "SAT", "09:00-12:00");
const D = section("MATH1010", "001", "MON", "10:00-11:00");

const ready = (value: ReturnType<typeof computeProposal>): ReadyProposal => {
  if (value.status !== "ready") throw new Error(`expected ready, got ${value.status}`);
  return value;
};

describe("computeProposal", () => {
  it("adds a section and reports its clash", () => {
    const result = ready(computeProposal([A], [{ type: "add", section: D }]));
    expect(result.result).toEqual([A, D]);
    expect(result.added).toEqual(["MATH1010-001"]);
    expect(result.leaving).toEqual([]);
    expect(result.unchanged).toEqual(["CISC3001-001"]);
    expect(result.conflicts).toEqual([expect.objectContaining({ day: "MON", overlap: "10:00-10:15" })]);
    expect(result.changed).toBe(true);
    expect(result.version).toBe(planVersion([A, D]));
  });

  it("switches a section of a course already in the plan", () => {
    const result = ready(computeProposal([A, B], [{ type: "add", section: A2 }]));
    expect(result.result).toEqual([A2, B]);
    expect(result.added).toEqual(["CISC3001-002"]);
    expect(result.leaving).toEqual(["CISC3001-001"]);
    expect(result.sections.find((item) => item.key === A2.key)?.replaces).toBe("CISC3001-001");
  });

  it("removes a course", () => {
    const result = ready(computeProposal([A, B], [{ type: "remove", courseCode: "econ1001" }]));
    expect(result.result).toEqual([A]);
    expect(result.leaving).toEqual(["ECON1001-003"]);
  });

  it("imports with replace, keeping the saved copy of unchanged sections", () => {
    const imported = [section("CISC3001", "001", "MON", "09:00-10:15", "LEE"), C];
    const result = ready(computeProposal([A, B], [{ type: "import", sections: imported }], "replace"));
    expect(result.result).toEqual([A, C]);
    expect(result.unchanged).toEqual(["CISC3001-001"]);
    expect(result.added).toEqual(["GEST1000-002"]);
    expect(result.leaving).toEqual(["ECON1001-003"]);
  });

  it("imports with merge, keeping other courses", () => {
    const result = ready(computeProposal([A, B], [{ type: "import", sections: [A2, C] }], "merge"));
    expect(result.result).toEqual([A2, B, C]);
    expect(result.added).toEqual(["CISC3001-002", "GEST1000-002"]);
    expect(result.leaving).toEqual(["CISC3001-001"]);
    expect(result.unchanged).toEqual(["ECON1001-003"]);
  });

  it("imports into a new plan without touching the current one", () => {
    const result = ready(computeProposal([A, B], [{ type: "import", sections: [A, C] }], "new_plan"));
    expect(result.result).toEqual([A, C]);
    expect(result.added).toEqual(["CISC3001-001", "GEST1000-002"]);
    expect(result.leaving).toEqual([]);
    expect(result.unchanged).toEqual([]);
  });

  it("finds weekend clashes", () => {
    const result = ready(
      computeProposal([], [{ type: "import", sections: [C, section("MATH2000", "001", "SAT", "11:00-12:30")] }]),
    );
    expect(result.conflicts).toEqual([expect.objectContaining({ day: "SAT", overlap: "11:00-12:00" })]);
  });

  it("reports nothing to change when the plan already matches", () => {
    const result = ready(computeProposal([A], [{ type: "add", section: A }]));
    expect(result.changed).toBe(false);
    expect(result.version).toBe(planVersion([A]));
  });

  it("lists sections without meeting times", () => {
    const noTimes = normalizePlanSection({ code: "GEND1001", prof: "WONG", section: "001", schedules: [] });
    expect(ready(computeProposal([], [{ type: "add", section: noTimes }])).unscheduled).toEqual(["GEND1001-001"]);
  });

  it("refuses more than 30 sections", () => {
    const many = Array.from({ length: 31 }, (_, index) =>
      section(`AAAA${1000 + index}`, "001", "MON", "08:00-08:30"),
    );
    expect(computeProposal([], [{ type: "import", sections: many }])).toEqual({
      status: "too_many_sections",
      count: 31,
      limit: 30,
    });
  });
});

describe("importProposal", () => {
  it("turns a resolution into an import proposal with unresolved items", () => {
    const proposal = importProposal(
      {
        term: { year: 2026, sem: 2 },
        resolved: [C],
        notOffered: [{ courseCode: "ECON1001", section: "003" }],
        duplicates: [{ courseCode: "CISC3001", section: "002" }],
        noMeetingTimes: [],
      },
      planVersion([]),
    );
    expect(proposal).toEqual({
      kind: "import",
      baseVersion: planVersion([]),
      operations: [{ type: "import", sections: [C] }],
      unresolved: [
        { label: "ECON1001-003", reason: "not_offered" },
        { label: "CISC3001-002", reason: "duplicate_course" },
      ],
    });
    expect(timetableProposalSchema.safeParse(proposal).success).toBe(true);
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/timetable-proposal.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `lib/timetable/proposal.ts`**

```ts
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
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/timetable-proposal.test.ts`
Expected: PASS. The weekend-clash test needs Plan 1 Task 2; if it fails with no `SAT` conflict, Plan 1 is not merged.

- [ ] **Step 5: Commit**

```bash
git add lib/timetable/proposal.ts tests/timetable-proposal.test.ts
git commit -m "feat(timetable): add the proposal model and diff"
```

---

### Task 6: One planner write for a whole proposal

**Files:**
- Modify: `lib/timetable/store.ts` (add `applySetSections`)
- Modify: `components/timetable/planner-provider.tsx` (add `setPlanSections`)
- Modify: `tests/assistant/read-only-planner.test.ts:17-18` (forbid the new write in assistant code)
- Test: `tests/timetable-store.test.ts`, `tests/components/planner-provider.test.tsx`

**Interfaces:**
- Consumes: `planPayloadSchema`, `normalizeCourseCode` from `@/lib/timetable/schema`.
- Produces:
  - `applySetSections(store, clientRef, sections): { store; error?: undefined } | { store; error: "missing" | "invalid" }` from `@/lib/timetable/store`. `invalid` covers more than 30 sections, two sections of one course, and any payload that fails `planPayloadSchema`.
  - `PlannerContextValue.setPlanSections(clientRef: string, sections: PlanSection[]): { ok: true } | { ok: false; error: "missing" | "invalid" }`. It saves locally and queues one sync, like `addSection`.

- [ ] **Step 1: Write the failing store tests**

In `tests/timetable-store.test.ts`, add `applySetSections` to the import from `@/lib/timetable/store`, and add:

```ts
describe("applySetSections", () => {
  it("replaces a plan's sections in one write", () => {
    const store = upsertPlanLocal(createEmptyStore(), plan());
    const result = applySetSections(store, "plan-1", [section("A", "ACCT1000"), section("B", "BIOL1000")]);
    expect(result.error).toBeUndefined();
    expect(result.store.plans["plan-1"].payload.sections.map((item) => item.key)).toEqual(["A", "B"]);
  });

  it("refuses two sections of one course and unknown plans", () => {
    const store = upsertPlanLocal(createEmptyStore(), plan());
    expect(applySetSections(store, "plan-1", [section("A", "ACCT1000"), section("B", "ACCT1000")]).error).toBe(
      "invalid",
    );
    expect(applySetSections(store, "missing", []).error).toBe("missing");
  });
});
```

- [ ] **Step 2: Write the failing provider test**

In `tests/components/planner-provider.test.tsx`, add this component after `Consumer`:

```tsx
const BulkConsumer = () => {
  const { activePlan, createPlan, setPlanSections, serverLoad } = useTimetablePlanner();
  return (
    <div>
      <span data-testid="bulk-count">{activePlan?.payload.sections.length ?? 0}</span>
      <span data-testid="bulk-server-load">{serverLoad}</span>
      <button
        onClick={() => {
          const plan = createPlan("导入");
          if (!plan) return;
          setPlanSections(plan.clientRef, [
            {
              key: "ACCT1000|CHAN|001",
              courseCode: "ACCT1000",
              prof: "CHAN",
              section: "001",
              color: "#2563eb",
              schedules: [{ date: "MON", time: "09:00-10:00", location: "" }],
            },
            {
              key: "GEST1000|LEE|002",
              courseCode: "GEST1000",
              prof: "LEE",
              section: "002",
              color: "#16a34a",
              schedules: [{ date: "SAT", time: "09:00-12:00", location: "" }],
            },
          ]);
        }}
      >
        bulk
      </button>
    </div>
  );
};
```

and this test inside `describe("TimetablePlannerProvider", ...)`:

```tsx
  it("writes a whole proposal into a new plan", async () => {
    render(
      <TimetablePlannerProvider>
        <BulkConsumer />
      </TimetablePlannerProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("bulk-server-load").textContent).toBe("ok"));
    fireEvent.click(screen.getByText("bulk"));
    expect(screen.getByTestId("bulk-count").textContent).toBe("2");
    const saved = JSON.parse(window.localStorage.getItem(storageKey("user_1")) ?? "{}");
    expect(saved.outbox.length).toBeGreaterThan(0);
  });
```

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run tests/timetable-store.test.ts tests/components/planner-provider.test.tsx`
Expected: FAIL, `applySetSections` / `setPlanSections` do not exist.

- [ ] **Step 4: Implement the store function**

In `lib/timetable/store.ts`, change the first line to:

```ts
import { normalizeCourseCode, planPayloadSchema, type PlanSection, type TimetablePlanPayload } from "./schema";
```

and add after `applyReplaceSection`:

```ts
export const applySetSections = (
  store: TimetableStore,
  clientRef: string,
  sections: PlanSection[],
):
  | { store: TimetableStore; error?: undefined }
  | { store: TimetableStore; error: "missing" | "invalid" } => {
  const plan = store.plans[clientRef];
  if (!plan) return { store, error: "missing" };
  const courses = new Set(sections.map((section) => normalizeCourseCode(section.courseCode)));
  const payload = { ...plan.payload, sections };
  if (courses.size !== sections.length || !planPayloadSchema.safeParse(payload).success) {
    return { store, error: "invalid" };
  }
  return {
    store: upsertPlanLocal(store, { ...plan, payload, syncState: "idle" }, false),
  };
};
```

- [ ] **Step 5: Implement the provider write**

In `components/timetable/planner-provider.tsx`:

Add `applySetSections,` to the import from `@/lib/timetable/store`.

In `PlannerContextValue`, add after `removeSection`:

```ts
  setPlanSections: (
    clientRef: string,
    sections: PlanSection[],
  ) => { ok: true } | { ok: false; error: "missing" | "invalid" };
```

Add after the `removeSection` callback:

```ts
  const setPlanSections = useCallback(
    (clientRef: string, sections: PlanSection[]) => {
      const result = applySetSections(storeRef.current, clientRef, sections);
      if (result.error) return { ok: false as const, error: result.error };
      updateStore(result.store);
      queuePlanSync(clientRef);
      return { ok: true as const };
    },
    [queuePlanSync, updateStore],
  );
```

Add `setPlanSections,` to the context `value` object (after `removeSection,`) and to its dependency array.

- [ ] **Step 6: Forbid the new write in assistant code**

In `tests/assistant/read-only-planner.test.ts`, replace `MUTATOR_PATTERN` with:

```ts
const MUTATOR_PATTERN =
  /\b(addSection|replaceSection|removeSection|setPlanSections|createPlan|renamePlan|deletePlan|setActivePlan|resolveConflict|apply(Add|Remove|Replace|Set)Section(s)?|upsertPlanLocal|removePlanLocal|queueMutation|coalesceOutbox)\b/;
```

- [ ] **Step 7: Run the tests**

Run: `npx vitest run tests/timetable-store.test.ts tests/components/planner-provider.test.tsx tests/assistant/read-only-planner.test.ts`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add lib/timetable/store.ts components/timetable/planner-provider.tsx tests/timetable-store.test.ts tests/components/planner-provider.test.tsx tests/assistant/read-only-planner.test.ts
git commit -m "feat(timetable): write a whole proposal in one planner operation"
```

---

### Task 7: `ProposalCard`

**Files:**
- Create: `components/timetable/proposal-card.tsx`
- Test: `tests/components/proposal-card.test.tsx` (create)

**Interfaces:**
- Consumes: `useTimetablePlanner()` → `activePlan`, `store`, `loadState`, `currentTerm`, `createPlan(name)`, `setPlanSections`, `resolveConflict`; `computeProposal`, `planVersion`, `IMPORT_MODES` (Task 5); `WeekGrid` (Plan 1 Task 4); `PLANNER_TERM_UNAVAILABLE`; `toast` from `@/lib/notify`.
- Produces: `export default function ProposalCard(props: { proposal: TimetableProposal; title?: string })`. Plan 3's tool renderer mounts it with a proposal from the tool result.

Card statuses and their text (the footer line has `role="status"`):

| Status | When | Text | Actions |
|---|---|---|---|
| `loading` | planner not ready or term unknown | Loading your timetable… | none |
| `empty_import` | an import with no sections offered this term (never offers Replace on an empty list) | None of these sections are offered this term. | none |
| `pending` | live plan version equals `baseVersion` and the diff changes something | Nothing changes until you approve. | Approve, Reject |
| `unchanged` | the diff changes nothing | Your timetable already matches this. | none |
| `stale` | the diff changes something but the plan version differs | Your plan changed. Ask again. | none |
| `too_many` | result over 30 sections | (red line) This would make N sections; a plan holds at most 30. | none |
| `rejected` | Reject pressed | Not applied. | none |
| `saving` | approved; outbox has a mutation for the plan | Saving… | none |
| `saved_local` | approved; plan sync state `offline` or `error` | Saved on this device. It will sync when the connection is back. | none |
| `sync_conflict` | approved; plan sync state `conflict` | This plan was changed somewhere else. Choose which version to keep. | Keep this version, Use the other version |
| `discarded` | approved; the student chose Use the other version, and the plan is no longer in conflict | Not applied. You kept the other version. | none |
| `saved` | approved; nothing queued | Saved to {plan name}. | none |

Approve writes into the active plan. If there is no active plan, or the mode is New plan, it first calls `createPlan` (`"我的课表"` when there is no plan, `"{active name} (SI WEB)"` for New plan); `null` shows `toast.error(PLANNER_TERM_UNAVAILABLE)` and writes nothing. After approval the card shows the approved diff, not a recomputed one.

The mode switch (Replace plan / Merge / New plan, default Replace) appears only for an import into a plan that already has sections, before approval or rejection.

- [ ] **Step 1: Write the failing tests**

Create `tests/components/proposal-card.test.tsx`:

```tsx
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { plannerMock, toastErrorMock } = vi.hoisted(() => ({
  plannerMock: vi.fn(),
  toastErrorMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/timetable/planner-provider", () => ({ useTimetablePlanner: plannerMock }));
vi.mock("@/lib/notify", () => ({
  toast: { error: toastErrorMock, success: vi.fn(), info: vi.fn() },
}));

import ProposalCard from "@/components/timetable/proposal-card";
import type { PlannerContextValue } from "@/components/timetable/planner-provider";
import { planVersion, type ProposalOperation, type TimetableProposal } from "@/lib/timetable/proposal";
import { normalizePlanSection, type PlanSection, type Weekday } from "@/lib/timetable/schema";
import { createEmptyStore, PLANNER_TERM_UNAVAILABLE, type LocalPlan } from "@/lib/timetable/store";

const section = (code: string, sec: string, date: Weekday, time: string, prof = "CHAN"): PlanSection =>
  normalizePlanSection({ code, prof, section: sec, schedules: [{ date, time, location: "" }] });

const A = section("CISC3001", "001", "MON", "09:00-10:15");
const B = section("ECON1001", "003", "TUE", "14:00-15:15");
const C = section("GEST1000", "002", "SAT", "09:00-12:00");
const D = section("MATH1010", "001", "MON", "10:00-11:00");

const plan = (sections: PlanSection[], clientRef = "plan-1", name = "我的课表"): LocalPlan => ({
  clientRef,
  name,
  year: 2026,
  sem: 2,
  payload: { schemaVersion: 1, sections },
  revision: 1,
  syncState: "idle",
});

const planner = (overrides: Partial<PlannerContextValue> = {}) => {
  const activePlan = "activePlan" in overrides ? overrides.activePlan : plan([A]);
  const value = {
    store: {
      ...createEmptyStore(),
      plans: activePlan ? { [activePlan.clientRef]: activePlan } : {},
    },
    loadState: "ready",
    serverLoad: "ok",
    syncState: "idle",
    currentTerm: { year: 2026, sem: 2 },
    createPlan: vi.fn(() => plan([], "plan-2", "New")),
    setPlanSections: vi.fn(() => ({ ok: true as const })),
    resolveConflict: vi.fn(async () => undefined),
    ...overrides,
    activePlan,
  } as unknown as PlannerContextValue;
  plannerMock.mockReturnValue(value);
  return value;
};

const edit = (base: PlanSection[], operations: ProposalOperation[]): TimetableProposal => ({
  kind: "edit",
  baseVersion: planVersion(base),
  operations,
  unresolved: [],
});

const importOf = (base: PlanSection[], sections: PlanSection[]): TimetableProposal => ({
  kind: "import",
  baseVersion: planVersion(base),
  operations: [{ type: "import", sections }],
  unresolved: [],
});

const status = () => screen.getByRole("status").textContent;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ProposalCard", () => {
  it("shows the change and its clash, and approves into the active plan", () => {
    const value = planner();
    render(<ProposalCard proposal={edit([A], [{ type: "add", section: D }])} />);

    expect(screen.getByText("Adding (1)")).toBeTruthy();
    expect(screen.getByText("MATH1010-001")).toBeTruthy();
    expect(screen.getByText("Clashes (1)")).toBeTruthy();
    expect(status()).toBe("Nothing changes until you approve.");

    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(value.setPlanSections).toHaveBeenCalledWith("plan-1", [A, D]);
    expect(status()).toBe("Saved to 我的课表.");
  });

  it("lets the student choose how an import applies", () => {
    planner({ activePlan: plan([A, B]) });
    const imported = [section("CISC3001", "001", "MON", "09:00-10:15", "LEE"), C];
    render(<ProposalCard proposal={importOf([A, B], imported)} />);

    expect(screen.getByRole("radio", { name: "Replace plan" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Leaving (1)")).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "Merge" }));
    expect(screen.queryByText(/^Leaving/)).toBeNull();
    expect(screen.getByText("Unchanged: CISC3001-001, ECON1001-003")).toBeTruthy();
  });

  it("creates a separate plan for New plan", () => {
    const value = planner({ activePlan: plan([A, B]) });
    render(<ProposalCard proposal={importOf([A, B], [A, C])} />);

    fireEvent.click(screen.getByRole("radio", { name: "New plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(value.createPlan).toHaveBeenCalledWith("我的课表 (SI WEB)");
    expect(value.setPlanSections).toHaveBeenCalledWith("plan-2", [A, C]);
  });

  it("creates the first plan when there is none", () => {
    const value = planner({ activePlan: undefined });
    render(<ProposalCard proposal={importOf([], [C])} />);

    expect(screen.queryByRole("radiogroup")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(value.createPlan).toHaveBeenCalledWith("我的课表");
    expect(value.setPlanSections).toHaveBeenCalledWith("plan-2", [C]);
  });

  it("writes nothing when a plan cannot be created yet", () => {
    const value = planner({ activePlan: undefined, createPlan: vi.fn(() => null) });
    render(<ProposalCard proposal={importOf([], [C])} />);

    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(toastErrorMock).toHaveBeenCalledWith(PLANNER_TERM_UNAVAILABLE);
    expect(value.setPlanSections).not.toHaveBeenCalled();
  });

  it("marks a proposal built on an older plan as stale", () => {
    planner({ activePlan: plan([A, B]) });
    render(<ProposalCard proposal={edit([A], [{ type: "add", section: D }])} />);
    expect(status()).toBe("Your plan changed. Ask again.");
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("says when the plan already matches", () => {
    planner();
    render(<ProposalCard proposal={edit([A], [{ type: "add", section: A }])} />);
    expect(status()).toBe("Your timetable already matches this.");
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("refuses a result over the plan limit", () => {
    planner({ activePlan: undefined });
    const many = Array.from({ length: 31 }, (_, index) =>
      section(`AAAA${1000 + index}`, "001", "MON", "08:00-08:30"),
    );
    render(<ProposalCard proposal={importOf([], many)} />);
    expect(screen.getByText(/a plan holds at most 30/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("rejects without writing", () => {
    const value = planner();
    render(<ProposalCard proposal={edit([A], [{ type: "add", section: D }])} />);
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(status()).toBe("Not applied.");
    expect(value.setPlanSections).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("follows the save through the planner's sync state", () => {
    planner();
    const proposal = edit([A], [{ type: "add", section: D }]);
    const { rerender } = render(<ProposalCard proposal={proposal} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    planner({
      store: {
        ...createEmptyStore(),
        plans: { "plan-1": plan([A, D]) },
        outbox: [
          { id: "m1", type: "update_plan", clientRef: "plan-1", baseRevision: 1, createdAt: 0, attempts: 0 },
        ],
      },
    });
    rerender(<ProposalCard proposal={proposal} />);
    expect(status()).toBe("Saving…");

    const conflicted = planner({
      store: {
        ...createEmptyStore(),
        plans: { "plan-1": { ...plan([A, D]), syncState: "conflict" } },
      },
    });
    rerender(<ProposalCard proposal={proposal} />);
    expect(status()).toBe("This plan was changed somewhere else. Choose which version to keep.");
    fireEvent.click(screen.getByRole("button", { name: "Keep this version" }));
    expect(conflicted.resolveConflict).toHaveBeenCalledWith("plan-1", "keepLocal");
  });

  it("waits for the planner before offering approval", () => {
    planner({ loadState: "loading" });
    render(<ProposalCard proposal={edit([A], [{ type: "add", section: D }])} />);
    expect(status()).toBe("Loading your timetable…");
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("never offers to empty the plan when nothing could be imported", () => {
    const value = planner({ activePlan: plan([A, B]) });
    render(
      <ProposalCard
        proposal={{ ...importOf([A, B], []), unresolved: [{ label: "ECON1001-003", reason: "not_offered" }] }}
      />,
    );
    expect(status()).toBe("None of these sections are offered this term.");
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByText(/^Leaving/)).toBeNull();
    expect(value.setPlanSections).not.toHaveBeenCalled();
  });

  it("lists what could not be included and sections without meeting times", () => {
    planner({ activePlan: undefined });
    const noTimes = normalizePlanSection({ code: "GEND1001", prof: "WONG", section: "001", schedules: [] });
    render(
      <ProposalCard
        proposal={{
          ...importOf([], [noTimes]),
          unresolved: [{ label: "ECON1001-003", reason: "not_offered" }],
        }}
      />,
    );
    expect(screen.getByText("ECON1001-003: not offered this term")).toBeTruthy();
    expect(screen.getByText("no meeting times")).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/components/proposal-card.test.tsx`
Expected: FAIL, module `@/components/timetable/proposal-card` not found.

- [ ] **Step 3: Implement `components/timetable/proposal-card.tsx`**

```tsx
"use client";

import React, { useMemo, useState } from "react";

import { useTimetablePlanner } from "@/components/timetable/planner-provider";
import WeekGrid from "@/components/timetable/week-grid";
import { Button } from "@/components/ui/button";
import { formatAcademicYear } from "@/lib/config/term-format";
import { toast } from "@/lib/notify";
import { sectionLabel } from "@/lib/timetable/analysis";
import {
  computeProposal,
  IMPORT_MODES,
  planVersion,
  type ImportMode,
  type ProposalSection,
  type ReadyProposal,
  type TimetableProposal,
  type UnresolvedReason,
} from "@/lib/timetable/proposal";
import { PLANNER_TERM_UNAVAILABLE } from "@/lib/timetable/store";

type CardStatus =
  | "loading"
  | "empty_import"
  | "pending"
  | "unchanged"
  | "stale"
  | "too_many"
  | "rejected"
  | "saving"
  | "saved_local"
  | "sync_conflict"
  | "saved";

const MODE_LABELS: Record<ImportMode, string> = {
  replace: "Replace plan",
  merge: "Merge",
  new_plan: "New plan",
};

const MODE_HELP: Record<ImportMode, string> = {
  replace: "Your plan becomes exactly this timetable.",
  merge: "Adds these sections and keeps your other courses. A course already in your plan switches to the imported section.",
  new_plan: "Creates a separate plan and leaves this one unchanged.",
};

const UNRESOLVED_TEXT: Record<UnresolvedReason, string> = {
  not_offered: "not offered this term",
  duplicate_course: "skipped, one section per course",
  not_found: "not found this term",
  not_in_plan: "not in your plan",
};

const STATUS_TEXT: Record<Exclude<CardStatus, "saved">, string> = {
  loading: "Loading your timetable…",
  empty_import: "None of these sections are offered this term.",
  pending: "Nothing changes until you approve.",
  unchanged: "Your timetable already matches this.",
  stale: "Your plan changed. Ask again.",
  too_many: "",
  rejected: "Not applied.",
  saving: "Saving…",
  saved_local: "Saved on this device. It will sync when the connection is back.",
  sync_conflict: "This plan was changed somewhere else. Choose which version to keep.",
};

function SectionGroup({
  heading,
  sections,
  unscheduled,
}: {
  heading: string;
  sections: ProposalSection[];
  unscheduled: string[];
}) {
  if (sections.length === 0) return null;
  return (
    <div className="space-y-1">
      <h4 className="text-xs font-semibold">
        {heading} ({sections.length})
      </h4>
      <ul className="space-y-0.5 text-xs">
        {sections.map((section) => {
          const label = sectionLabel(section);
          return (
            <li key={section.key} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-medium">{label}</span>
              <span className="text-muted-foreground">{section.courseTitle ?? section.prof}</span>
              {section.replaces && <span className="text-muted-foreground">replaces {section.replaces}</span>}
              {unscheduled.includes(label) && <span className="text-muted-foreground">no meeting times</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function ProposalCard({
  proposal,
  title = "Proposed timetable change",
}: {
  proposal: TimetableProposal;
  title?: string;
}) {
  const { activePlan, store, loadState, currentTerm, createPlan, setPlanSections, resolveConflict } =
    useTimetablePlanner();
  const [mode, setMode] = useState<ImportMode>("replace");
  const [approved, setApproved] = useState<{ clientRef: string; snapshot: ReadyProposal } | null>(null);
  const [rejected, setRejected] = useState(false);

  const baseSections = useMemo(() => activePlan?.payload.sections ?? [], [activePlan]);
  const isImport = proposal.operations.some((operation) => operation.type === "import");
  const emptyImport =
    isImport &&
    proposal.operations.every((operation) => operation.type !== "import" || operation.sections.length === 0);
  const canChooseMode = isImport && !emptyImport && baseSections.length > 0;
  const effectiveMode: ImportMode = canChooseMode ? mode : "replace";
  const computed = useMemo(
    () => computeProposal(baseSections, proposal.operations, effectiveMode),
    [baseSections, proposal.operations, effectiveMode],
  );

  const targetPlan = approved ? store.plans[approved.clientRef] : undefined;
  const status: CardStatus = (() => {
    if (approved) {
      if (targetPlan?.syncState === "conflict") return "sync_conflict";
      if (targetPlan?.syncState === "offline" || targetPlan?.syncState === "error") return "saved_local";
      return store.outbox.some((mutation) => mutation.clientRef === approved.clientRef) ? "saving" : "saved";
    }
    if (rejected) return "rejected";
    if (emptyImport) return "empty_import";
    if (loadState !== "ready" || !currentTerm) return "loading";
    if (computed.status === "too_many_sections") return "too_many";
    if (!computed.changed) return "unchanged";
    if (planVersion(baseSections) !== proposal.baseVersion) return "stale";
    return "pending";
  })();

  const shown = approved?.snapshot ?? (!emptyImport && computed.status === "ready" ? computed : null);
  const addedKeys = useMemo(
    () => new Set(shown?.sections.filter((item) => item.change === "added").map((item) => item.key) ?? []),
    [shown],
  );

  const approve = () => {
    if (status !== "pending" || computed.status !== "ready") return;
    let clientRef = activePlan?.clientRef;
    if (!activePlan || effectiveMode === "new_plan") {
      const plan = createPlan(activePlan ? `${activePlan.name} (SI WEB)` : "我的课表");
      if (!plan) {
        toast.error(PLANNER_TERM_UNAVAILABLE);
        return;
      }
      clientRef = plan.clientRef;
    }
    if (!clientRef) return;
    const result = setPlanSections(clientRef, computed.result);
    if (!result.ok) {
      toast.error("This change could not be saved. Ask again.");
      return;
    }
    setApproved({ clientRef, snapshot: computed });
  };

  const planName = approved
    ? targetPlan?.name
    : activePlan && effectiveMode !== "new_plan"
      ? activePlan.name
      : "New plan";
  const term = currentTerm ? formatAcademicYear(currentTerm.year, currentTerm.sem) : null;

  return (
    <section aria-label={title} className="min-w-0 space-y-3 rounded-lg border border-border p-3 text-sm">
      <header className="space-y-0.5">
        <h3 className="text-base font-semibold leading-snug">{title}</h3>
        <p className="text-xs text-muted-foreground">{[planName, term].filter(Boolean).join(" · ")}</p>
      </header>

      {canChooseMode && !approved && !rejected && (
        <div className="space-y-1">
          <div role="radiogroup" aria-label="How to import" className="flex flex-wrap gap-1">
            {IMPORT_MODES.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={mode === option}
                data-selected={mode === option}
                onClick={() => setMode(option)}
                className="rounded border border-border px-2 py-1 text-xs data-[selected=true]:border-brand data-[selected=true]:bg-surface-subtle"
              >
                {MODE_LABELS[option]}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{MODE_HELP[mode]}</p>
        </div>
      )}

      {!approved && computed.status === "too_many_sections" && (
        <p className="text-xs text-destructive-strong">
          This would make {computed.count} sections; a plan holds at most {computed.limit}.
        </p>
      )}

      {shown && (
        <>
          <div className="overflow-hidden rounded border border-border-subtle p-1">
            <WeekGrid sections={shown.result} mini emphasizeKeys={addedKeys} />
          </div>
          <SectionGroup
            heading="Adding"
            sections={shown.sections.filter((item) => item.change === "added")}
            unscheduled={shown.unscheduled}
          />
          <SectionGroup
            heading="Leaving"
            sections={shown.sections.filter((item) => item.change === "leaving")}
            unscheduled={shown.unscheduled}
          />
          {shown.unchanged.length > 0 && (
            <p className="text-xs text-muted-foreground">Unchanged: {shown.unchanged.join(", ")}</p>
          )}
          {shown.conflicts.length > 0 && (
            <div className="space-y-1">
              <h4 className="text-xs font-semibold text-destructive-strong">Clashes ({shown.conflicts.length})</h4>
              <ul className="space-y-0.5 text-xs text-destructive-strong">
                {shown.conflicts.map((conflict) => (
                  <li key={`${conflict.day}-${conflict.a}-${conflict.b}-${conflict.overlap}`}>
                    {conflict.day} {conflict.overlap}: {conflict.a} and {conflict.b}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {proposal.unresolved.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-xs font-semibold">Not included</h4>
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {proposal.unresolved.map((item) => (
              <li key={`${item.reason}-${item.label}`}>
                {item.label}: {UNRESOLVED_TEXT[item.reason]}
              </li>
            ))}
          </ul>
        </div>
      )}

      <footer className="space-y-2 border-t border-border pt-2">
        <p role="status" className="text-xs text-muted-foreground">
          {status === "saved" ? `Saved to ${targetPlan?.name ?? "your timetable"}.` : STATUS_TEXT[status]}
        </p>
        {status === "pending" && (
          <div className="flex gap-2">
            <Button size="sm" onClick={approve}>
              Approve
            </Button>
            <Button size="sm" variant="outline" onClick={() => setRejected(true)}>
              Reject
            </Button>
          </div>
        )}
        {status === "sync_conflict" && approved && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void resolveConflict(approved.clientRef, "keepLocal")}>
              Keep this version
            </Button>
            <Button size="sm" variant="outline" onClick={() => void resolveConflict(approved.clientRef, "useServer")}>
              Use the other version
            </Button>
          </div>
        )}
      </footer>
    </section>
  );
}
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/components/proposal-card.test.tsx tests/assistant/read-only-planner.test.ts`
Expected: PASS. If "Saved to 我的课表." fails after Approve, check that the mocked `store.plans` contains `plan-1` (the `planner()` helper builds it from `activePlan`).

- [ ] **Step 5: Commit**

```bash
git add components/timetable/proposal-card.tsx tests/components/proposal-card.test.tsx
git commit -m "feat(timetable): add the proposal approval card"
```

---

### Task 8: Import dialog

**Files:**
- Create: `components/timetable/import-dialog.tsx`
- Test: `tests/components/import-dialog.test.tsx` (create)

**Interfaces:**
- Consumes: `extractImportPairs` (Task 1), `resolveImport` and `TimetableApiError` from `@/lib/timetable/client` (Task 4), `importProposal`, `planVersion` (Task 5), `ProposalCard` (Task 7), `useTimetablePlanner().activePlan`.
- Produces: `export default function ImportDialog(props: { prominent?: boolean })`, a trigger button labelled "Import from SI WEB" that opens the dialog.

Behaviour:
- The textarea is labelled "SI WEB timetable text". Its text stays in component state and is cleared once a preview is built.
- Under the textarea, one line:
  - `N sections detected` (or `1 section detected`).
  - `Found N sections; a plan holds at most 30.` when there are more than 30.
  - `Found course codes but no section numbers. Copy the Timetable page itself.` when there are codes without sections and no pairs.
  - `No courses found — check that the whole page was copied.` otherwise, for non-empty text.
- Preview is disabled unless 1–30 pairs were found. It sends only the pairs, then shows `ProposalCard` with `title="Import from SI WEB"`, computed against the active plan at that moment.
- Errors: 429 → `Too many imports. Try again later.`; anything else → `Course data is unavailable. Try again.`
- "Paste again" returns to the paste step.

- [ ] **Step 1: Write the failing tests**

Create `tests/components/import-dialog.test.tsx`:

```tsx
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { plannerMock, resolveImportMock } = vi.hoisted(() => ({
  plannerMock: vi.fn(),
  resolveImportMock: vi.fn(),
}));

vi.mock("@/components/timetable/planner-provider", () => ({ useTimetablePlanner: plannerMock }));
vi.mock("@/lib/timetable/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/timetable/client")>();
  return { ...actual, resolveImport: resolveImportMock };
});
vi.mock("@/components/timetable/proposal-card", () => ({
  default: ({ proposal }: { proposal: unknown }) => <pre data-testid="proposal">{JSON.stringify(proposal)}</pre>,
}));

import ImportDialog from "@/components/timetable/import-dialog";
import { SIWEB_SAMPLE_PAIRS, SIWEB_TIMETABLE_SAMPLE } from "@/tests/fixtures/siweb-timetable";

const open = () => {
  render(<ImportDialog />);
  fireEvent.click(screen.getByRole("button", { name: "Import from SI WEB" }));
};

const paste = (value: string) =>
  fireEvent.change(screen.getByLabelText("SI WEB timetable text"), { target: { value } });

beforeEach(() => {
  plannerMock.mockReturnValue({ activePlan: undefined });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ImportDialog", () => {
  it("detects sections and sends only code-section pairs", async () => {
    resolveImportMock.mockResolvedValue({
      term: { year: 2026, sem: 2 },
      resolved: [],
      notOffered: [{ courseCode: "ECOM1001", section: "003" }],
      duplicates: [],
      noMeetingTimes: [],
    });
    open();
    paste(SIWEB_TIMETABLE_SAMPLE);
    expect(screen.getByText("3 sections detected")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await waitFor(() => expect(screen.getByTestId("proposal")).toBeTruthy());
    expect(resolveImportMock).toHaveBeenCalledWith(SIWEB_SAMPLE_PAIRS);
    const shown = screen.getByTestId("proposal").textContent ?? "";
    expect(shown).toContain('"reason":"not_offered"');
    expect(shown).not.toContain("CHAN TAI MAN");
  });

  it("explains when nothing is found", () => {
    open();
    paste("hello world");
    expect(screen.getByText("No courses found — check that the whole page was copied.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("explains codes without sections", () => {
    open();
    paste("MATH1010\nCISC3001");
    expect(
      screen.getByText("Found course codes but no section numbers. Copy the Timetable page itself."),
    ).toBeTruthy();
  });

  it("explains a failed lookup", async () => {
    resolveImportMock.mockRejectedValue(new Error("down"));
    open();
    paste(SIWEB_TIMETABLE_SAMPLE);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await waitFor(() => expect(screen.getByText("Course data is unavailable. Try again.")).toBeTruthy());
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/components/import-dialog.test.tsx`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `components/timetable/import-dialog.tsx`**

```tsx
"use client";

import React, { useMemo, useState } from "react";
import { ClipboardPaste } from "lucide-react";

import { useTimetablePlanner } from "@/components/timetable/planner-provider";
import ProposalCard from "@/components/timetable/proposal-card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { resolveImport, TimetableApiError } from "@/lib/timetable/client";
import { extractImportPairs } from "@/lib/timetable/import";
import { importProposal, planVersion, type TimetableProposal } from "@/lib/timetable/proposal";
import { TIMETABLE_LIMITS } from "@/lib/timetable/schema";

const detectionMessage = (text: string, extraction: ReturnType<typeof extractImportPairs>) => {
  if (!text.trim()) return null;
  const count = extraction.pairs.length;
  if (count > TIMETABLE_LIMITS.maxSections) {
    return `Found ${count} sections; a plan holds at most ${TIMETABLE_LIMITS.maxSections}.`;
  }
  if (count > 0) return `${count} ${count === 1 ? "section" : "sections"} detected`;
  if (extraction.codesWithoutSection.length > 0) {
    return "Found course codes but no section numbers. Copy the Timetable page itself.";
  }
  return "No courses found — check that the whole page was copied.";
};

export default function ImportDialog({ prominent = false }: { prominent?: boolean }) {
  const { activePlan } = useTimetablePlanner();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [proposal, setProposal] = useState<TimetableProposal | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const extraction = useMemo(() => extractImportPairs(text), [text]);
  const count = extraction.pairs.length;
  const canPreview = count > 0 && count <= TIMETABLE_LIMITS.maxSections && !loading;

  const reset = () => {
    setText("");
    setProposal(null);
    setError(null);
    setLoading(false);
  };

  const preview = async () => {
    setLoading(true);
    setError(null);
    try {
      const resolution = await resolveImport(extraction.pairs);
      setProposal(importProposal(resolution, planVersion(activePlan?.payload.sections ?? [])));
      setText("");
    } catch (failure) {
      setError(
        failure instanceof TimetableApiError && failure.status === 429
          ? "Too many imports. Try again later."
          : "Course data is unavailable. Try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant={prominent ? "default" : "outline"} className="gap-1">
          <ClipboardPaste size={14} aria-hidden />
          Import from SI WEB
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import from SI WEB</DialogTitle>
          <DialogDescription>
            Only course codes and section numbers are read. Nothing else leaves your browser.
          </DialogDescription>
        </DialogHeader>

        {proposal ? (
          <div className="space-y-3">
            <ProposalCard proposal={proposal} title="Import from SI WEB" />
            <Button size="sm" variant="outline" onClick={() => setProposal(null)}>
              Paste again
            </Button>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Open myUM or the UM App, then SI WEB → Timetable.</li>
              <li>Press Ctrl+A (⌘A on a Mac), then Ctrl+C (⌘C).</li>
              <li>Paste below.</li>
            </ol>
            <Textarea
              aria-label="SI WEB timetable text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={6}
              placeholder="Paste your SI WEB timetable here"
            />
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {detectionMessage(text, extraction)}
            </p>
            {error && <p className="text-xs text-destructive-strong">{error}</p>}
            <Button size="sm" disabled={!canPreview} onClick={() => void preview()}>
              {loading ? "Checking…" : "Preview"}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/components/import-dialog.test.tsx`
Expected: PASS. If the Preview button query finds two buttons, check that the trigger is labelled "Import from SI WEB" and not "Preview".

- [ ] **Step 5: Commit**

```bash
git add components/timetable/import-dialog.tsx tests/components/import-dialog.test.tsx
git commit -m "feat(timetable): add the SI WEB import dialog"
```

---

### Task 9: Place the import on the timetable page

**Files:**
- Modify: `components/timetable/plan-header.tsx` (add an `actions` slot)
- Modify: `app/timetable/page.tsx`
- Test: `tests/components/timetable-page.test.tsx`

**Interfaces:**
- Consumes: `ImportDialog` (Task 8).
- Produces: `PlanHeader` prop `actions?: React.ReactNode`, rendered before the share button. The page shows the import button prominently when there is no plan or the active plan is empty, and as an outline button otherwise.

- [ ] **Step 1: Write the failing page tests**

In `tests/components/timetable-page.test.tsx`, add inside `describe("TimetablePage", ...)`:

```tsx
  it("offers the SI WEB import before any plan exists", () => {
    useUserMock.mockReturnValue({ isLoaded: true, isSignedIn: true });
    plannerMock.mockReturnValue({
      store: emptyStore,
      activePlan: undefined,
      createPlan: vi.fn(),
      renamePlan: vi.fn(),
      deletePlan: vi.fn(),
      setActivePlan: vi.fn(),
      removeSection: vi.fn(),
      syncState: "idle",
    });

    render(<TimetablePage />);
    expect(screen.getByRole("button", { name: "Import from SI WEB" })).toBeTruthy();
  });

  it("offers the SI WEB import in the plan header", () => {
    useUserMock.mockReturnValue({ isLoaded: true, isSignedIn: true });
    const activePlan = {
      clientRef: "plan-1",
      name: "我的课表",
      year: 2026,
      sem: 2,
      payload: { schemaVersion: 1, sections: [] },
      revision: 1,
      syncState: "idle",
    };
    plannerMock.mockReturnValue({
      store: { plans: { "plan-1": activePlan } },
      activePlan,
      createPlan: vi.fn(),
      renamePlan: vi.fn(),
      deletePlan: vi.fn(),
      setActivePlan: vi.fn(),
      removeSection: vi.fn(),
      syncState: "idle",
    });

    render(<TimetablePage />);
    expect(screen.getByRole("button", { name: "Import from SI WEB" })).toBeTruthy();
  });
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/components/timetable-page.test.tsx`
Expected: FAIL, no "Import from SI WEB" button.

- [ ] **Step 3: Add the header slot**

In `components/timetable/plan-header.tsx`, add `actions,` to the destructured props and `actions?: React.ReactNode;` to the props type, and render it as the first child of the right-hand `div`:

```tsx
      <div className="flex items-center gap-2">
        {actions}
        <ShareDialog plan={activePlan} />
```

- [ ] **Step 4: Use it on the page**

In `app/timetable/page.tsx`, add the import:

```tsx
import ImportDialog from "@/components/timetable/import-dialog";
```

In the no-plan branch, replace the `Create timetable` button block with:

```tsx
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (!createPlan("我的课表")) toast.error(PLANNER_TERM_UNAVAILABLE);
            }}
            className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground"
          >
            Create timetable
          </button>
          <ImportDialog prominent />
        </div>
```

(The `onClick` body is the one Plan 1 Task 7 introduced; keep it.)

Pass the dialog to `PlanHeader`:

```tsx
        actions={<ImportDialog prominent={activePlan.payload.sections.length === 0} />}
```

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/components/timetable-page.test.tsx tests/components/import-dialog.test.tsx`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add components/timetable/plan-header.tsx app/timetable/page.tsx tests/components/timetable-page.test.tsx
git commit -m "feat(timetable): offer SI WEB import on the timetable page"
```

---

### Task 10: Check the extractor against a real SI WEB paste

This task needs the user. A subagent must not invent a sample; the controller asks the user and runs it.

**Files:**
- Create: `tests/fixtures/siweb-timetable-real.txt` (supplied by the user, redacted)
- Modify: `tests/timetable-import-extract.test.ts`
- Possibly modify: `lib/timetable/import.ts`

- [ ] **Step 1: Get the sample**

Ask the user for a real SI WEB Timetable page copied with Ctrl+A / Ctrl+C, with their name, student ID, and email replaced by placeholders. Save it verbatim as `tests/fixtures/siweb-timetable-real.txt`.

- [ ] **Step 2: Show the user what the extractor finds**

Create a throwaway file `tests/print-siweb.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { it } from "vitest";

import { extractImportPairs } from "@/lib/timetable/import";

it("prints", () => {
  const text = readFileSync("tests/fixtures/siweb-timetable-real.txt", "utf8");
  console.log(text.split("\n").length, "lines");
  console.log(JSON.stringify(extractImportPairs(text), null, 2));
});
```

Run: `npx vitest run tests/print-siweb.test.ts`, then delete `tests/print-siweb.test.ts`.

Ask the user to confirm the pairs match their real timetable.

- [ ] **Step 3: Lock it in with a test**

Add `import { readFileSync } from "node:fs";` to the imports of `tests/timetable-import-extract.test.ts`, and add inside `describe("extractImportPairs", ...)` (the `pairs` list is exactly what the user confirmed):

```ts
it("reads a real redacted SI WEB paste", () => {
  const text = readFileSync("tests/fixtures/siweb-timetable-real.txt", "utf8");
  expect(extractImportPairs(text).pairs).toEqual([
    // the pairs the user confirmed in Step 2, in order
  ]);
});
```

The empty list above is deliberately incomplete: fill it with the confirmed pairs before running. If the extractor missed or invented pairs, change `COURSE_PATTERN` in `lib/timetable/import.ts`, rerun the whole extractor file, and keep the synthetic tests passing.

- [ ] **Step 4: Record the chat threshold**

Count the lines in the real sample and the pairs it yields. Write both numbers into Plan 3's "Chat paste threshold" note so the `≥ 3 lines and ≥ 2 pairs` rule is checked against real data.

- [ ] **Step 5: Commit**

```bash
git add tests/fixtures/siweb-timetable-real.txt tests/timetable-import-extract.test.ts lib/timetable/import.ts
git commit -m "test(timetable): check import extraction against a real SI WEB paste"
```

---

### Task 11: Full verification

**Files:** none changed unless a check fails.

- [ ] **Step 1: Typecheck, lint, tests**

Run: `./node_modules/.bin/tsc --noEmit && npm run lint && npx vitest run`
Expected: all exit 0.

- [ ] **Step 2: Manual check in the browser**

Run `npm run dev`, sign in, open `/timetable`:
- With no plan: "Import from SI WEB" is shown next to Create timetable. Paste the real sample, Preview, Approve. A plan appears with the imported sections, Saturday classes included.
- With a plan: import again; Replace / Merge / New plan change the Adding and Leaving lists; Approve on Merge keeps other courses.
- In DevTools → Network, the import request body contains only `pairs`.
- Reopen the dialog and preview the same paste: the card says "Your timetable already matches this."

- [ ] **Step 3: Push**

```bash
git push origin dev
```

Expected: CI passes on `dev`.
