# V3 Plan 1 — Foundations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `dev` releasable and make the planner correct for semester 2: green typecheck and CI on `dev`, weekend meetings stored and drawn, one shared section builder, and the planner's current term read from `app_config` instead of build-time environment variables.

**Architecture:** Weekend support is one exported `WEEKDAYS` list (`MON`–`SUN`) plus `visibleWeekdays()`, so weekday-only weeks look exactly as they do today and weekend days appear only when a meeting needs them. The current term travels with the planner's existing `GET /api/timetable/plans` response and is cached in the planner's local store. That keeps static pages free of the term and makes a term rollover an `app_config` change with no rebuild.

**Tech Stack:** Next.js App Router, React, TypeScript, Zod, Vitest + Testing Library, Supabase, Clerk.

**Spec:** [`docs/superpowers/specs/2026-12-12-what2reg-v3-design.md`](../specs/2026-12-12-what2reg-v3-design.md) §6.1, §6.2, §9.2 step 1.

**Spec correction applied here:** §6.2 says the root layout reads `getAppConfig()`. That would bake the term into statically generated pages (for example `app/catalog/[...departments]`, which uses `generateStaticParams`). This plan sends the term with `GET /api/timetable/plans` instead. The behaviour the spec requires is unchanged.

## Global Constraints

- `schemaVersion` stays `1`. The weekday change only adds allowed values.
- A plan holds one section per course; at most 30 sections (`TIMETABLE_LIMITS.maxSections`).
- The week grid draws Monday–Friday, 08:00–20:00. It adds a Saturday or Sunday column only when a stored meeting falls on that day, and extends hours only when a stored meeting needs it.
- The current term is `app_config.current_year` / `app_config.current_sem`. `NEXT_PUBLIC_CURRENT_YEAR` and `NEXT_PUBLIC_CURRENT_SEM` are not read anywhere after this plan.
- The active plan is a plan for the current term. No fallback to a plan from another term.
- Weekend meetings already dropped from old plans are not recovered.
- Commands: tests `npx vitest run <path>`, typecheck `./node_modules/.bin/tsc --noEmit`, lint `npm run lint`.

---

### Task 1: Green typecheck and CI on `dev`

**Files:**
- Modify: `tests/components/admin-assistant-settings.test.tsx:113`
- Modify: `.github/workflows/ci.yml:3-6`

**Interfaces:**
- Consumes: nothing.
- Produces: a `dev` branch where `tsc --noEmit` exits 0 and CI runs on every push.

- [ ] **Step 1: Confirm the failure**

Run: `./node_modules/.bin/tsc --noEmit`
Expected: exit 1 with `tests/components/admin-assistant-settings.test.tsx(114,28): error TS2345: Argument of type 'Element' is not assignable to parameter of type 'HTMLElement'.`

- [ ] **Step 2: Fix the query type**

In `tests/components/admin-assistant-settings.test.tsx`, change line 113 from:

```tsx
    const stepsField = screen.getByLabelText("Steps per run").closest("div.space-y-1");
```

to:

```tsx
    const stepsField = screen.getByLabelText("Steps per run").closest<HTMLElement>("div.space-y-1");
```

- [ ] **Step 3: Run CI on `dev` pushes**

In `.github/workflows/ci.yml`, replace:

```yaml
on:
  push:
    branches: [main]
  pull_request:
```

with:

```yaml
on:
  push:
    branches: [main, dev]
  pull_request:
```

- [ ] **Step 4: Verify**

Run: `./node_modules/.bin/tsc --noEmit && npx vitest run tests/components/admin-assistant-settings.test.tsx`
Expected: tsc exits 0; the test file passes.

- [ ] **Step 5: Commit**

```bash
git add tests/components/admin-assistant-settings.test.tsx .github/workflows/ci.yml
git commit -m "fix(ci): type the settings test query and run CI on dev"
```

---

### Task 2: Weekend days in the plan model

**Files:**
- Modify: `lib/timetable/schema.ts:17-45`
- Modify: `lib/timetable/analysis.ts:1-6,66,170-193`
- Modify: `lib/timetable/common-free.ts`
- Modify: `lib/assistant/timetable-context.ts:1-45` (schedule schema only)
- Test: `tests/timetable-schema.test.ts`, `tests/timetable-analysis.test.ts`, `tests/timetable-common-free.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `WEEKDAYS: readonly ["MON","TUE","WED","THU","FRI","SAT","SUN"]` from `@/lib/timetable/schema`
  - `type Weekday = (typeof WEEKDAYS)[number]` (now includes `SAT`, `SUN`)
  - `visibleWeekdays(sections: { schedules: { date: Weekday }[] }[]): Weekday[]`, which returns Monday–Friday plus any weekend day that has a meeting, in calendar order
  - `analyzeTimetable(...).days` covers `visibleWeekdays(sections)`
  - `computeCommonFree` covers `visibleWeekdays` of both plans

- [ ] **Step 1: Write failing schema tests**

Add to `tests/timetable-schema.test.ts`. Extend the import to:

```ts
import {
  colorForKey,
  makeSectionKey,
  normalizeSchedule,
  planPayloadSchema,
  visibleWeekdays,
  type Weekday,
} from "@/lib/timetable/schema";
```

and add inside `describe("timetable schema", ...)`:

```ts
  it("keeps weekend meetings", () => {
    expect(
      normalizeSchedule({ date: "sat", time: "09:00-12:00", location: "E22-3001" }),
    ).toEqual({ date: "SAT", time: "09:00-12:00", location: "E22-3001" });
    expect(normalizeSchedule({ date: "SUN", time: "10:00-11:00" })).toEqual({
      date: "SUN",
      time: "10:00-11:00",
      location: "",
    });
  });

  it("accepts a saved Saturday meeting", () => {
    const result = planPayloadSchema.safeParse({
      schemaVersion: 1,
      sections: [
        {
          key: "GEST1000|LEE|001",
          courseCode: "GEST1000",
          prof: "LEE",
          section: "001",
          color: "#2563eb",
          schedules: [{ date: "SAT", time: "09:00-12:00", location: "" }],
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("lists school days plus weekend days that have meetings", () => {
    const meeting = (date: Weekday) => ({
      schedules: [{ date, time: "09:00-10:00", location: "" }],
    });
    expect(visibleWeekdays([meeting("MON")])).toEqual(["MON", "TUE", "WED", "THU", "FRI"]);
    expect(visibleWeekdays([meeting("SUN"), meeting("TUE")])).toEqual([
      "MON",
      "TUE",
      "WED",
      "THU",
      "FRI",
      "SUN",
    ]);
  });
```

- [ ] **Step 2: Write the failing analysis test**

Add inside the top-level `describe` of `tests/timetable-analysis.test.ts`. It reuses the file's existing `planSection(key, code, section, date, time)` helper:

```ts
  it("adds weekend days only when they have meetings and checks their clashes", () => {
    const weekdayOnly = analyzeTimetable([
      planSection("A|P|001", "AAAA1000", "001", "MON", "09:00-10:00"),
    ]);
    expect(weekdayOnly.days.map((day) => day.day)).toEqual(["MON", "TUE", "WED", "THU", "FRI"]);

    const withSaturday = analyzeTimetable([
      planSection("A|P|001", "AAAA1000", "001", "SAT", "09:00-11:00"),
      planSection("B|P|001", "BBBB1000", "001", "SAT", "10:00-12:00"),
    ]);
    expect(withSaturday.days.map((day) => day.day)).toEqual([
      "MON",
      "TUE",
      "WED",
      "THU",
      "FRI",
      "SAT",
    ]);
    expect(withSaturday.conflicts).toEqual([
      expect.objectContaining({ day: "SAT", overlap: "10:00-11:00" }),
    ]);
  });
```

- [ ] **Step 3: Write the failing common-free test**

Add inside `describe("computeCommonFree", ...)` in `tests/timetable-common-free.test.ts`. It uses the file's existing `section(key, date, time)` helper:

```ts
  it("includes a weekend day when either plan meets that day", () => {
    const slots = computeCommonFree([section("GEST1000", "SAT", "09:00-12:00")], []);
    expect(slots.filter((slot) => slot.date === "SAT")).toEqual([
      { date: "SAT", start: "08:00", end: "09:00" },
      { date: "SAT", start: "12:00", end: "20:00" },
    ]);
    expect(slots.some((slot) => slot.date === "SUN")).toBe(false);
  });
```

- [ ] **Step 4: Run the tests to see them fail**

Run: `npx vitest run tests/timetable-schema.test.ts tests/timetable-analysis.test.ts tests/timetable-common-free.test.ts`
Expected: FAIL. `visibleWeekdays` is not exported; Saturday normalizes to `null`; days lack `SAT`.

- [ ] **Step 5: Implement in `lib/timetable/schema.ts`**

Replace lines 17–45 (from `const WEEK_DAYS` through the end of `scheduleSchema`) with:

```ts
export const WEEKDAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;

export type Weekday = (typeof WEEKDAYS)[number];

const SCHOOL_DAYS: readonly Weekday[] = ["MON", "TUE", "WED", "THU", "FRI"];

export const visibleWeekdays = (
  sections: { schedules: { date: Weekday }[] }[],
): Weekday[] => {
  const used = new Set<Weekday>();
  for (const section of sections) {
    for (const schedule of section.schedules) used.add(schedule.date);
  }
  return WEEKDAYS.filter((day) => SCHOOL_DAYS.includes(day) || used.has(day));
};

export const normalizeSchedule = (schedule: {
  date?: unknown;
  time?: unknown;
  location?: unknown;
}) => {
  const date = String(schedule.date ?? "").trim().toUpperCase() as Weekday;
  const time = String(schedule.time ?? "").trim().replace(/\s+/g, "");
  const location = String(schedule.location ?? "").trim();

  if (!WEEKDAYS.includes(date)) return null;
  if (!/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(time)) return null;

  const [start, end] = time.split("-");
  const startMinutes = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5));
  const endMinutes = Number(end.slice(0, 2)) * 60 + Number(end.slice(3, 5));
  if (!(startMinutes < endMinutes)) return null;

  return { date, time, location };
};

export const scheduleSchema = z.object({
  date: z.enum(WEEKDAYS),
  time: z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/),
  location: z.string().optional().default(""),
});
```

- [ ] **Step 6: Implement in `lib/timetable/analysis.ts`**

Change the schema import (line 6) to:

```ts
import { visibleWeekdays, WEEKDAYS, type PlanSection, type Weekday } from "@/lib/timetable/schema";
```

Delete line 66 (`const WEEKDAYS: Weekday[] = ["MON", "TUE", "WED", "THU", "FRI"];`).

Inside `analyzeTimetable`, replace:

```ts
  const meetingsByDay = new Map<Weekday, AnalyzedMeeting[]>();
  for (const day of WEEKDAYS) meetingsByDay.set(day, []);
```

with:

```ts
  const dayOrder = visibleWeekdays(deduped);
  const meetingsByDay = new Map<Weekday, AnalyzedMeeting[]>();
  for (const day of dayOrder) meetingsByDay.set(day, []);
```

and replace `const days: DaySummary[] = WEEKDAYS.map((day) => {` with:

```ts
  const days: DaySummary[] = dayOrder.map((day) => {
```

The `WEEKDAYS.indexOf(...)` comparisons for `earliest` / `latestEnd` stay; they now use the shared calendar order.

- [ ] **Step 7: Implement in `lib/timetable/common-free.ts`**

Replace lines 1–10 with:

```ts
import { minutesToTime, timeToMinutes } from "@/lib/timetable/conflicts";
import { visibleWeekdays, type PlanSection, type Weekday } from "@/lib/timetable/schema";

const START = 8 * 60;
const END = 20 * 60;
const MIN_GAP = 30;

type Interval = { start: number; end: number };
export type CommonFreeSlot = { date: Weekday; start: string; end: string };
```

and in `computeCommonFree` replace `for (const date of DAYS) {` with:

```ts
  for (const date of visibleWeekdays([...planA, ...planB])) {
```

- [ ] **Step 8: Widen the assistant digest schema**

In `lib/assistant/timetable-context.ts`, add `WEEKDAYS` to the existing import from `@/lib/timetable/schema`, and in `contextPlanSectionSchema` replace:

```ts
      date: z.enum(["MON", "TUE", "WED", "THU", "FRI"]),
```

with:

```ts
      date: z.enum(WEEKDAYS),
```

- [ ] **Step 9: Run the tests**

Run: `npx vitest run tests/timetable-schema.test.ts tests/timetable-analysis.test.ts tests/timetable-common-free.test.ts tests/assistant/timetable-context.test.ts`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add lib/timetable/schema.ts lib/timetable/analysis.ts lib/timetable/common-free.ts lib/assistant/timetable-context.ts tests/timetable-schema.test.ts tests/timetable-analysis.test.ts tests/timetable-common-free.test.ts
git commit -m "feat(timetable): store and analyse weekend meetings"
```

---

### Task 3: One section builder for discovery, preview, and import

**Files:**
- Create: `lib/timetable/plan-section-builder.ts`
- Modify: `lib/assistant/discovery/sections.ts`
- Modify: `lib/assistant/timetable-candidates.ts`
- Modify: `lib/assistant/timetable-preview.ts` (weekday schemas)
- Modify: `lib/assistant/check-plan-conflicts.ts` (weekday schema)
- Modify: `lib/assistant/discovery/schema.ts:7` (`discoveryWeekdays`)
- Test: `tests/timetable-plan-section-builder.test.ts` (create), `tests/assistant/discovery-sections.test.ts:77-85`, `tests/assistant/discovery.test.ts:198-216`, `tests/assistant/timetable-preview.test.ts:140-150`, `tests/assistant/check-plan-conflicts.test.ts:217-235`

**Interfaces:**
- Consumes: `normalizePlanSection`, `normalizeSchedule` from Task 2's `schema.ts`.
- Produces (Plan 2's `resolveImportPairs` uses this):

```ts
export type CatalogMeeting = { day: string; start: string; end: string; location?: string | null };
export type BuiltPlanSection = { planSection: PlanSection; droppedMeetings: number };
export function buildPlanSection(input: {
  courseCode: string;
  prof: string;
  section: string;
  courseTitle?: string;
  credits?: number;
  meetings: CatalogMeeting[];
}): BuiltPlanSection;
```

- [ ] **Step 1: Write the failing builder test**

Create `tests/timetable-plan-section-builder.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { buildPlanSection } from "@/lib/timetable/plan-section-builder";

describe("buildPlanSection", () => {
  it("keeps weekend meetings and normalises identity", () => {
    const { planSection, droppedMeetings } = buildPlanSection({
      courseCode: "gest1000",
      prof: " Lee  Ka ",
      section: "001",
      meetings: [{ day: "SAT", start: "09:00", end: "12:00", location: " E22-3001 " }],
    });
    expect(droppedMeetings).toBe(0);
    expect(planSection).toMatchObject({
      key: "GEST1000|LEE KA|001",
      courseCode: "GEST1000",
      prof: "Lee Ka",
      section: "001",
      schedules: [{ date: "SAT", time: "09:00-12:00", location: "E22-3001" }],
    });
  });

  it("counts meetings it cannot store", () => {
    const { planSection, droppedMeetings } = buildPlanSection({
      courseCode: "CISC1000",
      prof: "CHAN",
      section: "002",
      meetings: [
        { day: "TBA", start: "09:00", end: "10:00" },
        { day: "MON", start: "11:00", end: "10:00" },
        { day: "TUE", start: "14:00", end: "15:15", location: null },
      ],
    });
    expect(droppedMeetings).toBe(2);
    expect(planSection.schedules).toEqual([{ date: "TUE", time: "14:00-15:15", location: "" }]);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run tests/timetable-plan-section-builder.test.ts`
Expected: FAIL, module `@/lib/timetable/plan-section-builder` not found.

- [ ] **Step 3: Implement the builder**

Create `lib/timetable/plan-section-builder.ts`:

```ts
import { normalizePlanSection, normalizeSchedule, type PlanSection } from "@/lib/timetable/schema";

export type CatalogMeeting = { day: string; start: string; end: string; location?: string | null };

export type BuiltPlanSection = { planSection: PlanSection; droppedMeetings: number };

export function buildPlanSection(input: {
  courseCode: string;
  prof: string;
  section: string;
  courseTitle?: string;
  credits?: number;
  meetings: CatalogMeeting[];
}): BuiltPlanSection {
  const schedules = input.meetings.map((meeting) => ({
    date: meeting.day,
    time: `${meeting.start}-${meeting.end}`,
    location: (meeting.location ?? "").trim(),
  }));
  const droppedMeetings = schedules.filter((schedule) => normalizeSchedule(schedule) === null).length;

  return {
    planSection: normalizePlanSection({
      code: input.courseCode,
      courseTitle: input.courseTitle,
      prof: input.prof,
      section: input.section,
      credits: input.credits,
      schedules,
    }),
    droppedMeetings,
  };
}
```

- [ ] **Step 4: Run it to see it pass**

Run: `npx vitest run tests/timetable-plan-section-builder.test.ts`
Expected: PASS.

- [ ] **Step 5: Update the weekend expectations in the assistant tests**

Saturday sections are no longer "unsupported", so four tests change.

In `tests/assistant/discovery-sections.test.ts`, replace the test at lines 77–85 with:

```ts
  it("keeps Saturday meetings in the plan section", () => {
    const discoveryPool = pool({
      instructorRows: [pwcRow({ pwcId: 1, courseCode: "GEST1000" })],
      offers: [offer(1, "001", ["SAT 10:00-11:15"])],
    });

    const [candidate] = buildSectionCandidates(discoveryPool);
    expect(candidate?.meetings).toEqual([{ day: "SAT", start: "10:00", end: "11:15" }]);
    expect(candidate?.meetingsComplete).toBe(true);
    expect(candidate?.planSection.schedules).toEqual([
      { date: "SAT", time: "10:00-11:15", location: "" },
    ]);
  });
```

In `tests/assistant/discovery.test.ts`, in the test `"incomplete candidate meetings with required.startAfter goes to unverified"`, replace:

```ts
      offers: [offer(4, "001", ["MON 11:00-12:15 E11", "SAT 11:00-12:15 E11"])],
```

with:

```ts
      offers: [offer(4, "001", ["MON 11:00-12:15 E11", "TBA"])],
```

In `tests/assistant/timetable-preview.test.ts`, replace the test `"marks weekend catalog meetings as partial"` with:

```ts
  it("includes weekend catalog meetings in the preview", async () => {
    const result = await runPreviewTimetable(
      readyState(),
      { add: [{ code: "MATH1010", instructor: "HO SIU MING", section: "003" }] },
      deps(),
    );
    expect(result).toMatchObject({ status: "ready", partial: [] });
    expect(timetablePreviewResultSchema.safeParse(result).success).toBe(true);
    if (result.status !== "ready") return;
    expect(result.facts.week?.find((day) => day.day === "SAT")?.meetings).toEqual([
      "MATH1010-003 09:00-12:00",
    ]);
  });
```

Add `timetablePreviewResultSchema` to that file's import from `@/lib/assistant/timetable-preview`.

In `tests/assistant/check-plan-conflicts.test.ts`, replace the test `"never calls a weekend-only section conflict-free"` with:

```ts
  it("checks a weekend-only section like any other", async () => {
    const result = await runCheckPlanConflicts(
      readyState(completeFixturePlan),
      { code: "MATH1010", instructor: "HO SIU MING", section: "003" },
      deps(),
    );
    expect(result).toMatchObject({
      status: "checked",
      sections: [
        {
          section: "003",
          complete: true,
          meetings: ["SAT 09:00-12:00 E22-3001"],
          conflicts: [],
          fit: "verified_no_clash",
        },
      ],
    });
  });
```

- [ ] **Step 6: Run them to see them fail**

Run: `npx vitest run tests/assistant/discovery-sections.test.ts tests/assistant/timetable-preview.test.ts tests/assistant/check-plan-conflicts.test.ts tests/assistant/discovery.test.ts`
Expected: the discovery-sections test fails (`meetingsComplete` is `false`, `planSection.schedules` is empty). The preview test fails on the schema assertion, because the preview result schema only allows Monday–Friday. The conflict test may already pass.

- [ ] **Step 7: Widen the assistant result schemas**

These schemas validate tool results before the chat renders them; a weekday they reject makes the whole result "malformed", and `tsc` does not catch it.

In `lib/assistant/timetable-preview.ts`:
- Add `WEEKDAYS` to the import from `@/lib/timetable/schema`.
- Replace `const weekdaySchema = z.enum(["MON", "TUE", "WED", "THU", "FRI"]);` with `const weekdaySchema = z.enum(WEEKDAYS);`.
- In `timetablePreviewResultSchema`, replace `day: z.enum(["MON", "TUE", "WED", "THU", "FRI"]),` with `day: weekdaySchema,`.
- Delete `const WEEKDAYS: Weekday[] = ["MON", "TUE", "WED", "THU", "FRI"];` (the loop in `focusDayForPreview` now uses the imported list).

In `lib/assistant/check-plan-conflicts.ts`:
- Add `WEEKDAYS` to the import from `@/lib/timetable/schema`.
- In `sectionConflictSchema`, replace `day: z.enum(["MON", "TUE", "WED", "THU", "FRI"])` with `day: z.enum(WEEKDAYS)`.

In `lib/assistant/discovery/schema.ts`:
- Add `import { WEEKDAYS } from "@/lib/timetable/schema";`.
- Replace line 7 with `export const discoveryWeekdays = WEEKDAYS;`. Discovery clashes come from `analyzeTimetable`, which can now report `SUN`; without this `discover.ts` fails `tsc`.

After Task 2, `npx tsc --noEmit` also reports the day-label maps in `components/assistant/timetable-preview-tool-render.tsx`. That is expected; Task 4 replaces them.

Then confirm no Monday–Friday-only list is left outside the files Task 4 replaces:

Run: `rg -n '"THU", "FRI"\]' lib components`
Expected: only `components/timetable/week-grid.tsx` and `components/assistant/timetable-preview-tool-render.tsx` (Task 4).

- [ ] **Step 8: Use the builder in discovery**

In `lib/assistant/discovery/sections.ts`:

Replace the schema import (lines 4–9) with:

```ts
import { normalizeCourseCode, normalizeSection, type PlanSection } from "@/lib/timetable/schema";
import { buildPlanSection } from "@/lib/timetable/plan-section-builder";
```

Replace the `ParsedSlot` type with:

```ts
type ParsedSlot = {
  meeting: Meeting;
  line: string;
  location: string;
};
```

In `parseOfferMeeting`, delete the line `const plannerSupported = weekday !== "SAT" && weekday !== "SUN";` and change the return to:

```ts
  return { meeting, line, location };
```

In `buildFromGroup`, delete `let hasUnsupportedDay = false;` and `if (!parsed.plannerSupported) hasUnsupportedDay = true;`, and change the completeness check to:

```ts
  if (meetings.length === 0 || droppedMeeting || hasEmptyOffer) {
    meetingsComplete = false;
  }
```

Replace the `const planSection = normalizePlanSection({ ... });` block with:

```ts
  const { planSection } = buildPlanSection({
    courseCode: normalizedCode,
    prof: primaryInstructor.instructor,
    section: normalizedSection,
    meetings: slots.map((slot) => ({
      day: slot.meeting.day,
      start: slot.meeting.start,
      end: slot.meeting.end,
      location: slot.location,
    })),
  });
```

- [ ] **Step 9: Use the builder in preview candidates**

In `lib/assistant/timetable-candidates.ts`, replace the schema import (lines 4–9) with:

```ts
import { normalizeSection, type PlanSection } from "@/lib/timetable/schema";
import { buildPlanSection } from "@/lib/timetable/plan-section-builder";
```

and replace `toCandidateOption` with:

```ts
const toCandidateOption = (
  courseCode: string,
  instructor: string,
  section: CourseSection,
): CandidateOption => {
  const built = buildPlanSection({
    courseCode,
    prof: instructor,
    section: section.section,
    meetings: section.schedules.map((schedule) => ({
      day: schedule.weekday,
      start: schedule.startTime,
      end: schedule.endTime,
      location: schedule.location,
    })),
  });

  return {
    section: section.section,
    meetings: section.schedules.map(meetingLine),
    planSection: built.planSection,
    unsupportedMeetings: built.droppedMeetings,
  };
};
```

- [ ] **Step 10: Run the assistant suites**

Run: `npx vitest run tests/timetable-plan-section-builder.test.ts tests/assistant`
Expected: PASS. If `check-plan-conflicts` reports `fit: "incomplete"`, print `result` and confirm the state is `readyState(completeFixturePlan)`; the full fixture includes `GEND1001`, which has no times.

- [ ] **Step 11: Commit**

```bash
git add lib/timetable/plan-section-builder.ts lib/assistant/discovery/sections.ts lib/assistant/timetable-candidates.ts lib/assistant/timetable-preview.ts lib/assistant/check-plan-conflicts.ts lib/assistant/discovery/schema.ts tests/timetable-plan-section-builder.test.ts tests/assistant/discovery-sections.test.ts tests/assistant/discovery.test.ts tests/assistant/timetable-preview.test.ts tests/assistant/check-plan-conflicts.test.ts
git commit -m "refactor(timetable): share one catalog-to-plan section builder"
```

---

### Task 4: Weekend columns and extended hours in the UI

**Files:**
- Modify: `components/timetable/week-grid.tsx` (full replacement below)
- Modify: `components/assistant/timetable-preview-tool-render.tsx:25-40,100-140`
- Test: `tests/components/week-grid.test.tsx`

**Interfaces:**
- Consumes: `visibleWeekdays`, `PlanSection` from Task 2.
- Produces: `weekGridHours(sections: PlanSection[]): { start: number; end: number }` (minutes since midnight, whole hours) exported from `components/timetable/week-grid.tsx`. Plan 2's `ProposalCard` reuses `WeekGrid` unchanged.

- [ ] **Step 1: Write failing grid tests**

Add inside `describe("WeekGrid", ...)` in `tests/components/week-grid.test.tsx`:

```tsx
  it("adds a Saturday column only when a meeting needs it", () => {
    const { unmount } = render(<WeekGrid sections={sections} />);
    expect(screen.queryByText("SAT")).toBeNull();
    unmount();

    render(
      <WeekGrid
        sections={[
          {
            key: "GEST1000|LEE|001",
            courseCode: "GEST1000",
            prof: "LEE",
            section: "001",
            color: "#16a34a",
            schedules: [{ date: "SAT" as const, time: "09:00-12:00", location: "E22-3001" }],
          },
        ]}
      />,
    );
    expect(screen.getByText("SAT")).toBeTruthy();
    expect(screen.queryByText("SUN")).toBeNull();
    expect(screen.getByText("GEST1000-001")).toBeTruthy();
  });

  it("starts the grid earlier when a meeting starts before 08:00", () => {
    render(
      <WeekGrid
        sections={[
          {
            key: "MATH1000|HO|001",
            courseCode: "MATH1000",
            prof: "HO",
            section: "001",
            color: "#7c3aed",
            schedules: [{ date: "MON" as const, time: "07:00-08:00", location: "" }],
          },
        ]}
      />,
    );
    const block = screen.getByText("MATH1000-001").closest("[role='button']") as HTMLElement;
    expect(block.style.top).toBe("0px");
  });
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/components/week-grid.test.tsx`
Expected: FAIL. No `SAT` header, and the 07:00 block has a negative `top`.

- [ ] **Step 3: Replace `components/timetable/week-grid.tsx`**

```tsx
"use client";

import React, { useMemo } from "react";
import { useRouter } from "next/navigation";

import { buildReviewPath } from "@/lib/site";
import { detectScheduleConflicts, timeToMinutes } from "@/lib/timetable/conflicts";
import { visibleWeekdays, type PlanSection } from "@/lib/timetable/schema";

const DEFAULT_START_MINUTES = 8 * 60;
const DEFAULT_END_MINUTES = 20 * 60;

export const weekGridHours = (sections: PlanSection[]) => {
  let start = DEFAULT_START_MINUTES;
  let end = DEFAULT_END_MINUTES;
  for (const section of sections) {
    for (const schedule of section.schedules) {
      const [from, to] = schedule.time.split("-").map(timeToMinutes);
      start = Math.min(start, Math.floor(from / 60) * 60);
      end = Math.max(end, Math.ceil(to / 60) * 60);
    }
  }
  return { start, end };
};

export default function WeekGrid({
  sections,
  compact = false,
  mini = false,
  emphasizeKeys,
}: {
  sections: PlanSection[];
  compact?: boolean;
  mini?: boolean;
  emphasizeKeys?: ReadonlySet<string>;
}) {
  const router = useRouter();
  const conflictKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const conflict of detectScheduleConflicts(sections)) {
      keys.add(conflict.a.key);
      keys.add(conflict.b.key);
    }
    return keys;
  }, [sections]);
  const days = useMemo(() => visibleWeekdays(sections), [sections]);
  const hours = useMemo(() => weekGridHours(sections), [sections]);

  const pixelsPerHour = mini ? 12 : compact ? 40 : 60;
  const gridHeight = ((hours.end - hours.start) / 60) * pixelsPerHour;
  const columns = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };

  const openReviews = (courseCode: string, prof: string) => {
    router.push(buildReviewPath(courseCode, prof));
  };

  return (
    <div
      className={mini ? "w-full min-w-0" : compact ? "min-w-[560px]" : "min-w-[720px]"}
      aria-hidden={mini ? true : undefined}
    >
      <div
        className="grid border-b border-border text-center text-xs font-semibold text-muted-foreground"
        style={columns}
      >
        {days.map((day) => (
          <div key={day} className={mini ? "overflow-hidden py-1" : "py-2"}>
            {day}
          </div>
        ))}
      </div>
      <div className="grid" style={{ ...columns, height: gridHeight }}>
        {days.map((day) => (
          <div
            key={day}
            className={[
              "relative border-l border-border-subtle",
              mini ? "overflow-hidden" : "",
            ].join(" ")}
          >
            {sections.flatMap((section) =>
              section.schedules
                .filter((schedule) => schedule.date === day)
                .map((schedule, index) => {
                  const [start, end] = schedule.time.split("-");
                  const startMinutes = timeToMinutes(start) - hours.start;
                  const endMinutes = timeToMinutes(end) - hours.start;
                  const top = (startMinutes / 60) * pixelsPerHour;
                  const height = Math.max(
                    ((endMinutes - startMinutes) / 60) * pixelsPerHour,
                    mini ? 6 : compact ? 18 : 28,
                  );
                  const conflict = conflictKeys.has(section.key);
                  const emphasized = emphasizeKeys?.has(section.key) ?? false;

                  if (mini) {
                    return (
                      <div
                        key={`${section.key}-${schedule.date}-${schedule.time}-${index}`}
                        aria-hidden
                        className={[
                          "absolute left-0.5 right-0.5 rounded",
                          conflict ? "border border-destructive-strong" : "",
                          emphasized ? "border border-dashed border-foreground/70" : "",
                        ].join(" ")}
                        style={{
                          top,
                          height,
                          backgroundColor: section.color,
                        }}
                      />
                    );
                  }

                  return (
                    <div
                      key={`${section.key}-${schedule.date}-${schedule.time}-${index}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => openReviews(section.courseCode, section.prof)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openReviews(section.courseCode, section.prof);
                        }
                      }}
                      className={[
                        "absolute left-1 right-1 overflow-hidden rounded px-1 py-0.5 text-left text-white shadow-sm",
                        conflict ? "border-2 border-destructive-strong" : "",
                        emphasized ? "border border-dashed border-foreground/70" : "",
                      ].join(" ")}
                      style={{
                        top,
                        height,
                        backgroundColor: section.color,
                      }}
                    >
                      <div className="truncate text-[10px] font-semibold">
                        {section.courseCode}-{section.section}
                      </div>
                      {!compact && (
                        <div className="truncate text-[9px]">
                          {schedule.time}
                          {schedule.location ? ` · ${schedule.location}` : ""}
                        </div>
                      )}
                    </div>
                  );
                }),
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Let the preview day tabs follow the analysed days**

In `components/assistant/timetable-preview-tool-render.tsx`:

Delete `const WEEKDAYS: Weekday[] = ["MON", "TUE", "WED", "THU", "FRI"];` (line 25).

Add the weekend entries to both label maps:

```ts
const DAY_NAMES: Record<Weekday, string> = {
  MON: "Monday",
  TUE: "Tuesday",
  WED: "Wednesday",
  THU: "Thursday",
  FRI: "Friday",
  SAT: "Saturday",
  SUN: "Sunday",
};

const TAB_LABELS: Record<Weekday, string> = {
  MON: "Mon",
  TUE: "Tue",
  WED: "Wed",
  THU: "Thu",
  FRI: "Fri",
  SAT: "Sat",
  SUN: "Sun",
};
```

In `DayTabs`, add `const order = days.map((entry) => entry.day);` after the `conflictDays` memo. Replace the keyboard handler and the tab list source with:

```tsx
  const onKeyDown = (event: React.KeyboardEvent, day: Weekday) => {
    const index = order.indexOf(day);
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const next = order[(index + 1) % order.length];
      onSelect(next);
      focusTab(next);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const next = order[(index + order.length - 1) % order.length];
      onSelect(next);
      focusTab(next);
    } else if (event.key === "Home") {
      event.preventDefault();
      onSelect(order[0]);
      focusTab(order[0]);
    } else if (event.key === "End") {
      event.preventDefault();
      onSelect(order[order.length - 1]);
      focusTab(order[order.length - 1]);
    }
  };
```

and change `{WEEKDAYS.map((day) => {` in the tab list to `{order.map((day) => {`.

- [ ] **Step 5: Run the UI tests**

Run: `npx vitest run tests/components/week-grid.test.tsx tests/components/timetable-preview-tool-render.test.tsx tests/components/floating-planner.test.tsx`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add components/timetable/week-grid.tsx components/assistant/timetable-preview-tool-render.tsx tests/components/week-grid.test.tsx
git commit -m "feat(timetable): draw weekend columns and out-of-hours meetings"
```

---

### Task 5: Plans API returns the `app_config` term

**Files:**
- Modify: `app/api/timetable/plans/route.ts:1-34` (GET)
- Modify: `lib/timetable/client.ts:54-65` (`listPlans`)
- Test: `tests/api/timetable-plans-term.test.ts` (create), `tests/api/timetable-plans.test.ts:5-6`

**Interfaces:**
- Consumes: `getAppConfig()` from `@/lib/config/app-config` (returns `{ currentYear: number; currentSem: 1 | 2; ... }`).
- Produces:
  - `GET /api/timetable/plans` → `{ plans: ServerPlan[]; currentTerm: { year: number; sem: number } }`. With no `year` parameter it lists the `app_config` term.
  - `export type PlanTerm = { year: number; sem: number }` and `export type PlanList = { plans: ServerPlan[]; currentTerm: PlanTerm }` in `lib/timetable/client.ts`
  - `listPlans(params?: { year: number; sem?: number }): Promise<PlanList>`

- [ ] **Step 1: Write the failing route test**

Create `tests/api/timetable-plans-term.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { authMock, eqCalls } = vi.hoisted(() => ({
  authMock: vi.fn(),
  eqCalls: [] as Array<[string, unknown]>,
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: authMock }));
vi.mock("@/lib/config/app-config", () => ({
  getAppConfig: vi.fn(async () => ({
    currentYear: 2026,
    currentSem: 2,
    isPreenrollmentOpen: false,
    databaseLastUpdate: null,
    updatedAt: null,
    updatedBy: null,
  })),
}));
vi.mock("@/lib/supabase/admin", () => {
  const query: Record<string, unknown> = {};
  query.select = () => query;
  query.order = () => query;
  query.eq = (column: string, value: unknown) => {
    eqCalls.push([column, value]);
    return query;
  };
  query.then = (resolve: (value: unknown) => unknown) => resolve({ data: [], error: null });
  return { default: { from: () => query } };
});

import { GET } from "@/app/api/timetable/plans/route";

describe("timetable plan list term", () => {
  beforeEach(() => {
    eqCalls.length = 0;
    authMock.mockResolvedValue({ userId: "user_1" });
  });

  it("lists the app_config term and returns it when no term is requested", async () => {
    const response = await GET(new Request("http://localhost/api/timetable/plans"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ plans: [], currentTerm: { year: 2026, sem: 2 } });
    expect(eqCalls).toEqual([
      ["owner_clerk_id", "user_1"],
      ["year", 2026],
      ["sem", 2],
    ]);
  });

  it("keeps an explicit term filter", async () => {
    const response = await GET(new Request("http://localhost/api/timetable/plans?year=2025&sem=1"));
    expect(await response.json()).toEqual({ plans: [], currentTerm: { year: 2026, sem: 2 } });
    expect(eqCalls).toEqual([
      ["owner_clerk_id", "user_1"],
      ["year", 2025],
      ["sem", 1],
    ]);
  });
});
```

In `tests/api/timetable-plans.test.ts`, add after the existing `vi.mock("@/lib/supabase/admin", ...)` line:

```ts
vi.mock("@/lib/config/app-config", () => ({ getAppConfig: vi.fn() }));
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/api/timetable-plans-term.test.ts tests/api/timetable-plans.test.ts`
Expected: the new file FAILS (no `currentTerm` in the body; filters are `year 0`, `sem 0`). The existing file passes.

- [ ] **Step 3: Implement the route**

In `app/api/timetable/plans/route.ts`, add the import:

```ts
import { getAppConfig } from "@/lib/config/app-config";
```

and replace the `GET` function with:

```ts
export async function GET(request: Request) {
  const { userId } = await auth();
  if (!userId) return apiError("unauthorized", "Sign in required", 401);

  const config = await getAppConfig();
  const currentTerm = { year: config.currentYear, sem: config.currentSem };

  const { searchParams } = new URL(request.url);
  const requestedYear = searchParams.get("year");
  const requestedSem = searchParams.get("sem");
  const year = requestedYear === null ? currentTerm.year : Number(requestedYear);
  const sem =
    requestedYear === null
      ? currentTerm.sem
      : requestedSem === null
        ? Number.NaN
        : Number(requestedSem);

  let query = supabaseAdmin
    .from("timetable_plan")
    .select("*")
    .eq("owner_clerk_id", userId)
    .order("updated_at", { ascending: false });

  if (Number.isFinite(year)) query = query.eq("year", year);
  if (Number.isFinite(sem)) query = query.eq("sem", sem);

  const { data, error } = await query;
  if (error) {
    console.error("[timetable/plans] list failed:", error.message);
    return apiError("internal_error", "Unable to load timetable plans", 500);
  }

  return NextResponse.json({ plans: data ?? [], currentTerm });
}
```

- [ ] **Step 4: Update the client**

In `lib/timetable/client.ts`, replace `listPlans` with:

```ts
export type PlanTerm = { year: number; sem: number };

export type PlanList = { plans: ServerPlan[]; currentTerm: PlanTerm };

export const listPlans = async (params?: { year: number; sem?: number }): Promise<PlanList> => {
  const search = new URLSearchParams();
  if (params) {
    search.set("year", String(params.year));
    if (params.sem !== undefined) search.set("sem", String(params.sem));
  }
  const query = search.toString();
  return request<PlanList>(`/api/timetable/plans${query ? `?${query}` : ""}`);
};
```

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/api/timetable-plans-term.test.ts tests/api/timetable-plans.test.ts tests/timetable-catalog-client.test.ts`
Expected: PASS. `tsc` will now report the provider's three `listPlans` call sites; Task 6 fixes them.

- [ ] **Step 6: Commit**

```bash
git add app/api/timetable/plans/route.ts lib/timetable/client.ts tests/api/timetable-plans-term.test.ts tests/api/timetable-plans.test.ts
git commit -m "feat(timetable): return the app_config term with the plan list"
```

---

### Task 6: The planner owns the current term

**Files:**
- Modify: `lib/timetable/store.ts:37-43` (store type) and add a message constant
- Modify: `components/timetable/planner-provider.tsx` (context type, legacy migration, server load, `createPlan`, `activePlan`, `loadState`, value)
- Test: `tests/components/planner-provider.test.tsx`

**Interfaces:**
- Consumes: `listPlans(): Promise<PlanList>` and `PlanTerm` from Task 5.
- Produces:
  - `TimetableStore.currentTerm?: PlanTerm`, persisted with the store
  - `PLANNER_TERM_UNAVAILABLE: string` exported from `@/lib/timetable/store`
  - `PlannerContextValue.currentTerm: PlanTerm | null`
  - `PlannerContextValue.createPlan(name: string): LocalPlan | null` (`null` while the term is unknown)
  - `activePlan` is always a plan for `currentTerm`

- [ ] **Step 1: Write the failing provider tests**

In `tests/components/planner-provider.test.tsx`:

Change the `Consumer`'s button handler to:

```tsx
        onClick={() => {
          const plan = createPlan("我的课表");
          if (!plan) return;
          addSection(plan.clientRef, {
            key: "ACCT1000|CHAN|A01",
            courseCode: "ACCT1000",
            prof: "CHAN",
            section: "A01",
            color: "#2563eb",
            schedules: [
              { date: "MON", time: "09:00-10:00", location: "E4" },
            ],
          });
        }}
```

In `beforeEach`, change the stubbed fetch body from `JSON.stringify({ plans: [] })` to:

```ts
        new Response(JSON.stringify({ plans: [], currentTerm: { year: 2026, sem: 1 } }), {
```

In every existing test that clicks `add`, insert this line before the click so the term has arrived:

```tsx
    await waitFor(() => expect(screen.getByTestId("server-load").textContent).toBe("ok"));
```

Add these tests inside `describe("TimetablePlannerProvider", ...)`:

```tsx
  it("selects the plan for the term the server reports", async () => {
    const oldPlan = {
      clientRef: "old-term",
      serverId: 1,
      name: "Semester 1",
      year: 2026,
      sem: 1,
      payload: { schemaVersion: 1 as const, sections: [] },
      revision: 1,
      syncState: "idle" as const,
    };
    window.localStorage.setItem(
      storageKey("user_1"),
      JSON.stringify(upsertPlanLocal(createEmptyStore(), oldPlan)),
    );
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          plans: [
            {
              id: 2,
              client_ref: "new-term",
              owner_clerk_id: "user_1",
              name: "Semester 2",
              year: 2026,
              sem: 2,
              payload: { schemaVersion: 1, sections: [] },
              schema_version: 1,
              revision: 1,
              share_token: null,
              share_token_created_at: null,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            },
          ],
          currentTerm: { year: 2026, sem: 2 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("plan-name").textContent).toBe("Semester 2"));
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/timetable/plans");
  });

  it("does not fall back to a plan from another term", async () => {
    const oldPlan = {
      clientRef: "old-term",
      serverId: 1,
      name: "Semester 1",
      year: 2026,
      sem: 1,
      payload: { schemaVersion: 1 as const, sections: [] },
      revision: 1,
      syncState: "idle" as const,
    };
    window.localStorage.setItem(
      storageKey("user_1"),
      JSON.stringify(upsertPlanLocal(createEmptyStore(), oldPlan)),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ plans: [], currentTerm: { year: 2026, sem: 2 } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    render(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("server-load").textContent).toBe("ok"));
    expect(screen.getByTestId("plan-name").textContent).toBe("none");
  });
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/components/planner-provider.test.tsx`
Expected: FAIL. `tsc` / runtime errors on `createPlan` arity, and the plan name stays `Semester 1` because of the environment-variable term and the first-plan fallback.

- [ ] **Step 3: Extend the store**

In `lib/timetable/store.ts`, replace the `TimetableStore` type with:

```ts
export type TimetableStore = {
  schemaVersion: 1;
  plans: Record<string, LocalPlan>;
  activePlanByTerm: Record<string, string>;
  outbox: Mutation[];
  importedLegacyCart?: true;
  currentTerm?: { year: number; sem: number };
};

export const PLANNER_TERM_UNAVAILABLE =
  "Your timetable is still loading. Try again in a moment.";
```

- [ ] **Step 4: Rework the provider**

In `components/timetable/planner-provider.tsx`:

(a) Change the client import to include the term type:

```ts
import {
  createPlan as createPlanApi,
  deletePlan as deletePlanApi,
  listPlans,
  TimetableApiError,
  updatePlan as updatePlanApi,
  type PlanTerm,
  type ServerPlan,
} from "@/lib/timetable/client";
```

(b) In `PlannerContextValue`, add `currentTerm: PlanTerm | null;` after `serverLoad`, and change `createPlan` to:

```ts
  createPlan: (name: string) => LocalPlan | null;
```

(c) Add this function after `readStore`:

```ts
const takeLegacyCart = (store: TimetableStore, term: PlanTerm): TimetableStore | null => {
  if (
    typeof window === "undefined" ||
    store.importedLegacyCart ||
    Object.keys(store.plans).length > 0
  ) {
    return null;
  }
  const legacy = window.localStorage.getItem("timetableCart");
  if (!legacy) return null;
  try {
    const migrated = migrateLegacyCart(JSON.parse(legacy), term);
    if (!migrated) return null;
    const clientRef = crypto.randomUUID();
    const plan: LocalPlan = {
      clientRef,
      name: "我的课表",
      year: term.year,
      sem: term.sem,
      payload: migrated,
      revision: 0,
      syncState: "idle",
    };
    window.localStorage.removeItem("timetableCart");
    return queueMutation(upsertPlanLocal({ ...store, importedLegacyCart: true }, plan), {
      type: "create_plan",
      clientRef,
      baseRevision: 0,
    });
  } catch {
    window.localStorage.removeItem("timetableCart");
    return null;
  }
};
```

(d) In the signed-in branch of the load effect, replace everything from `const local = readStore(userId);` through the end of `loadServer` (the `markStoreLoaded` helper, the `migrate` function, `void migrate();`, `setHydrated(true);`, and `loadServer`) with:

```ts
    const local = readStore(userId);
    const initial = local.currentTerm
      ? takeLegacyCart(local, local.currentTerm) ?? local
      : local;
    updateStore(initial);
    setLoadedFor(userId);
    setHydrated(true);

    const loadServer = async () => {
      try {
        const { plans: serverPlans, currentTerm } = await listPlans();
        if (cancelled) return;
        let next: TimetableStore = { ...storeRef.current, currentTerm };
        for (const serverPlan of serverPlans) {
          const pending = next.outbox.some(
            (mutation) => mutation.clientRef === serverPlan.client_ref,
          );
          if (!pending) next = upsertPlanLocal(next, serverToLocal(serverPlan), false);
        }
        next = takeLegacyCart(next, currentTerm) ?? next;
        updateStore(next);
        setServerLoad("ok");
      } catch {
        if (!cancelled) setServerLoad("failed");
      }
    };
```

Keep the lines after it (`if (typeof navigator === "undefined" || navigator.onLine) void loadServer();` and the `online` listener) unchanged.

(e) In `resolveConflict`, change both `listPlans` calls to read `.plans`:

```ts
        const plans = (await listPlans({ year: plan.year, sem: plan.sem })).plans;
```

```ts
      const latest = (await listPlans({ year: plan.year, sem: plan.sem })).plans;
```

(f) Replace `createPlan` with:

```ts
  const createPlan = useCallback(
    (name: string): LocalPlan | null => {
      const term = storeRef.current.currentTerm;
      if (!term) return null;
      const clientRef = crypto.randomUUID();
      const plan: LocalPlan = {
        clientRef,
        name,
        year: term.year,
        sem: term.sem,
        payload: { schemaVersion: 1, sections: [] },
        revision: 0,
        syncState: "idle",
      };
      const next = queueMutation(upsertPlanLocal(storeRef.current, plan), {
        type: "create_plan",
        clientRef,
        baseRevision: 0,
      });
      updateStore(next);
      scheduleFlush();
      return plan;
    },
    [scheduleFlush, updateStore],
  );
```

(g) Replace the `activePlan` memo and `loadState` memo with:

```ts
  const currentTerm = store.currentTerm ?? null;

  const activePlan = useMemo(() => {
    if (!currentTerm) return undefined;
    const activeRef =
      store.activePlanByTerm[termKey(currentTerm.year, currentTerm.sem)] ??
      Object.values(store.plans).find(
        (plan) => plan.year === currentTerm.year && plan.sem === currentTerm.sem,
      )?.clientRef;
    return activeRef ? store.plans[activeRef] : undefined;
  }, [currentTerm, store]);

  const loadState = useMemo((): PlannerLoadState => {
    if (!isLoaded) return "loading";
    if (!userId) return "signed_out";
    if (loadedFor !== userId) return "loading";
    if (!currentTerm && serverLoad === "pending") return "loading";
    return "ready";
  }, [currentTerm, isLoaded, loadedFor, serverLoad, userId]);
```

(h) In the context `value` memo, add `currentTerm,` after `serverLoad,` in both the object and the dependency array.

- [ ] **Step 5: Run the provider tests**

Run: `npx vitest run tests/components/planner-provider.test.tsx tests/timetable-store.test.ts tests/timetable-migrate-legacy.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/timetable/store.ts components/timetable/planner-provider.tsx tests/components/planner-provider.test.tsx
git commit -m "feat(timetable): take the planner term from app_config"
```

---

### Task 7: Remove the build-time term from every consumer

**Files:**
- Modify: `app/timetable/page.tsx`
- Modify: `components/timetable/planner-sidebar.tsx:21-24,67`
- Modify: `components/timetable-schedule-card.tsx:12-15,68`
- Modify: `components/assistant/use-timetable-context.tsx`
- Delete: `lib/timetable/current-term.ts`
- Modify: `.env.example:22-23`
- Test: `tests/components/timetable-page.test.tsx`, `tests/assistant/timetable-context.test.ts:18`, and any test that mocks `useTimetablePlanner` for the assistant

**Interfaces:**
- Consumes: `createPlan(name): LocalPlan | null`, `currentTerm`, `PLANNER_TERM_UNAVAILABLE` from Task 6.
- Produces: no references to `NEXT_PUBLIC_CURRENT_YEAR`, `NEXT_PUBLIC_CURRENT_SEM`, or `plannerCurrentTerm` outside `cloudflare-env.d.ts` (generated).

- [ ] **Step 1: Write the failing page test**

In `tests/components/timetable-page.test.tsx`:

Add `toastErrorMock: vi.fn(),` to the `vi.hoisted` object and destructure it. Add `fireEvent` to the Testing Library import. Add the mock and import:

```tsx
vi.mock("@/lib/notify", () => ({
  toast: { error: toastErrorMock, success: vi.fn(), info: vi.fn() },
}));

import { PLANNER_TERM_UNAVAILABLE } from "@/lib/timetable/store";
```

Add the test:

```tsx
  it("tells the student when the term has not loaded yet", () => {
    useUserMock.mockReturnValue({ isLoaded: true, isSignedIn: true });
    plannerMock.mockReturnValue({
      store: emptyStore,
      activePlan: undefined,
      createPlan: vi.fn(() => null),
      renamePlan: vi.fn(),
      deletePlan: vi.fn(),
      setActivePlan: vi.fn(),
      removeSection: vi.fn(),
      syncState: "idle",
    });

    render(<TimetablePage />);
    fireEvent.click(screen.getByRole("button", { name: "Create timetable" }));
    expect(toastErrorMock).toHaveBeenCalledWith(PLANNER_TERM_UNAVAILABLE);
  });
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run tests/components/timetable-page.test.tsx`
Expected: FAIL, `toastErrorMock` not called.

- [ ] **Step 3: Update the timetable page**

In `app/timetable/page.tsx`, delete the `currentTerm` helper (lines 15–18), and add:

```tsx
import { toast } from "@/lib/notify";
import { PLANNER_TERM_UNAVAILABLE } from "@/lib/timetable/store";
```

Change the first create button's handler to:

```tsx
          onClick={() => {
            if (!createPlan("我的课表")) toast.error(PLANNER_TERM_UNAVAILABLE);
          }}
```

and `PlanHeader`'s `onCreate` to:

```tsx
        onCreate={() => {
          if (!createPlan(`我的课表 ${plans.length + 1}`)) toast.error(PLANNER_TERM_UNAVAILABLE);
        }}
```

- [ ] **Step 4: Update the sidebar and the review-page schedule card**

In `components/timetable/planner-sidebar.tsx`, delete the `currentTerm` helper (lines 21–24), add `import { PLANNER_TERM_UNAVAILABLE } from "@/lib/timetable/store";`, and replace `const plan = activePlan ?? createPlan("我的课表", currentTerm());` with:

```ts
    const plan = activePlan ?? createPlan("我的课表");
    if (!plan) {
      toast.error(PLANNER_TERM_UNAVAILABLE);
      return;
    }
```

In `components/timetable-schedule-card.tsx`, delete the `currentTerm` helper (lines 12–15), add the same import, and replace `const plan = activePlan ?? createPlan("我的课表", currentTerm());` with the same five lines.

- [ ] **Step 5: Update the assistant's timetable context**

Replace `components/assistant/use-timetable-context.tsx` lines 17–28 (the `plannerCurrentTerm` import through the first `useMemo`) with:

```tsx
export function useTimetableContext() {
  const { agent } = useAgent();
  const { activePlan, store, loadState, serverLoad, currentTerm } = useTimetablePlanner();
  const value = useMemo(() => {
    if (!currentTerm) {
      // Loading and unavailable digests are never compared against a term.
      return serializeTimetableContext({
        v: 1,
        status: loadState === "signed_out" || serverLoad === "failed" ? "unavailable" : "loading",
        currentTerm: { year: 0, sem: 0 },
      });
    }
    return serializeTimetableContext(
      buildTimetableContextPayload({ store, activePlan, loadState, serverLoad }, currentTerm),
    );
  }, [activePlan, currentTerm, store, loadState, serverLoad]);
```

- [ ] **Step 6: Remove the build-time term**

Delete `lib/timetable/current-term.ts`.

In `.env.example`, delete the lines `NEXT_PUBLIC_CURRENT_YEAR=2026` and `NEXT_PUBLIC_CURRENT_SEM=1`.

In `tests/assistant/timetable-context.test.ts`, delete the `plannerCurrentTerm` import and replace line 18 with:

```ts
const currentTerm = () => ({ year: 2026, sem: 1 });
```

Four more files import the deleted helper. In each, delete the `import { plannerCurrentTerm } from "@/lib/timetable/current-term";` line and replace every `plannerCurrentTerm()` call with `{ year: 2026, sem: 1 }`:

- `tests/components/assistant-panel.test.tsx` (lines 143 and 170)
- `tests/assistant/agent.test.ts` (lines 255, 277, 282 and 312)
- `evals/assistant/discovery-fixture.ts` (line 749)
- `evals/assistant/timetable-fixture.ts` (`timetablePayload`)

- [ ] **Step 7: Give test mocks of the planner a term**

Run: `rg -n "useTimetablePlanner|createPlan: h\\.mutate" tests/components/assistant-*.tsx tests/components/add-to-timetable.test.tsx tests/components/planner-sidebar.test.tsx tests/components/floating-planner.test.tsx`

In each mocked planner value that the assistant context hook reads (at least `tests/components/assistant-v2-3.integration.test.tsx` around line 432), add:

```ts
        currentTerm: { year: 2026, sem: 1 },
```

- [ ] **Step 8: Confirm nothing reads the old term**

Run: `rg -n "NEXT_PUBLIC_CURRENT_|plannerCurrentTerm|timetable/current-term" app components lib tests evals .env.example`
Expected: no output.

- [ ] **Step 9: Run the affected suites**

Run: `npx vitest run tests/components tests/assistant/timetable-context.test.ts tests/assistant/agent.test.ts && npx tsc --noEmit`
Expected: PASS, and no type errors (the eval fixtures are type-checked, not run).

- [ ] **Step 10: Commit**

```bash
git add -A app/timetable/page.tsx components/timetable/planner-sidebar.tsx components/timetable-schedule-card.tsx components/assistant/use-timetable-context.tsx lib/timetable/current-term.ts .env.example tests evals
git commit -m "refactor(timetable): drop the build-time term from the planner"
```

---

### Task 8: Full verification

**Files:** none changed unless a check fails.

**Interfaces:**
- Consumes: Tasks 1–7.
- Produces: a green `dev` ready for Plan 2.

- [ ] **Step 1: Typecheck**

Run: `./node_modules/.bin/tsc --noEmit`
Expected: exit 0.

- [ ] **Step 2: Lint**

Run: `npm run lint`
Expected: exit 0, no warnings.

- [ ] **Step 3: Full test suite**

Run: `npx vitest run`
Expected: all files pass. The count is at least 293 files and 2,593 tests plus the tests added here.

- [ ] **Step 4: Manual check in the browser**

Run `npm run dev`, sign in, and open `/timetable`:
- The network request to `/api/timetable/plans` has no query string, and its response includes `currentTerm`.
- With `app_config` on 2026/1, existing plans appear as before.
- Adding a Saturday section from a review page shows a `SAT` column on `/timetable`, and the section stays after a reload.

- [ ] **Step 5: Push**

```bash
git push origin dev
```

Expected: the CI workflow runs on `dev` and passes.
