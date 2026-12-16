import { describe, expect, it, vi } from "vitest";

import {
  parseTimetablePreviewResult,
  previewTimetableParameters,
  runPreviewTimetable,
  timetablePreviewResultSchema,
} from "@/lib/assistant/timetable-preview";
import type { TimetableToolDeps } from "@/lib/assistant/timetable-tools";
import type { TimetableState } from "@/lib/assistant/timetable-context";
import type { ImportPair, ImportResolution } from "@/lib/timetable/import";
import { planVersion } from "@/lib/timetable/proposal";
import { normalizePlanSection } from "@/lib/timetable/schema";
import { timetableVersion } from "@/lib/timetable/analysis";
import { McpToolError } from "@/lib/mcp/errors";
import type { AssistantCourseSectionsOutput } from "@/lib/assistant/assistant-output-schemas";
import type { GetCourseSectionsOutput } from "@/lib/mcp/schemas";
import { FIXTURE_CATALOG_SECTIONS, FIXTURE_PLAN } from "@/tests/fixtures/timetable-plan";

const fixtureLookup = (code: string, instructor: string): GetCourseSectionsOutput | undefined =>
  FIXTURE_CATALOG_SECTIONS.find(
    (entry) => entry.courseCode === code.toUpperCase() && entry.instructor === instructor,
  );

const readyState = (planSections = FIXTURE_PLAN.payload.sections, planTerm = { year: 2026, sem: 1 }): TimetableState => ({
  status: "ready",
  plan: {
    name: FIXTURE_PLAN.name,
    year: planTerm.year,
    sem: planTerm.sem,
    sections: planSections,
  },
  currentTerm: { year: 2026, sem: 1 },
  otherPlansThisTerm: 0,
  localOnly: false,
  truncated: false,
  version: timetableVersion(planSections),
});

const deps = (overrides?: Partial<TimetableToolDeps>): TimetableToolDeps => ({
  loadSections: async (input) => {
    const match = fixtureLookup(input.code, input.instructor);
    if (!match) throw new McpToolError("not_found");
    return { ...match, sectionDataComplete: true };
  },
  loadCatalogTerm: async () => ({ year: 2026, sem: 1 }),
  ...overrides,
});

describe("runPreviewTimetable", () => {
  it("previews the saved timetable focused on the first conflict day", async () => {
    const result = await runPreviewTimetable(readyState(), {}, deps());
    expect(result).toMatchObject({
      status: "ready",
      kind: "saved",
      focusDay: "TUE",
      version: timetableVersion(FIXTURE_PLAN.payload.sections),
    });
    if (result.status !== "ready") return;
    expect(result.sections).toHaveLength(5);
    expect(result.sections.every((section) => section.origin === "saved")).toBe(true);
  });

  it("honours a valid focusDay", async () => {
    const result = await runPreviewTimetable(readyState(), { focusDay: "THU" }, deps());
    expect(result).toMatchObject({ status: "ready", focusDay: "THU" });
  });

  it("adds a section and replaces the same course in the preview only", async () => {
    const planSnapshot = structuredClone(FIXTURE_PLAN);
    const result = await runPreviewTimetable(
      readyState(planSnapshot.payload.sections),
      { add: [{ code: "MATH1010", instructor: "HO SIU MING", section: "001" }] },
      deps(),
    );
    expect(planSnapshot).toEqual(FIXTURE_PLAN);
    expect(result).toMatchObject({
      status: "ready",
      kind: "hypothetical",
      replaced: ["MATH1010-002"],
    });
    if (result.status !== "ready") return;
    const added = result.sections.find((section) => section.origin === "added");
    expect(added?.section).toBe("001");
    expect(added?.replaces).toBe("MATH1010-002");
    const monday = result.facts.week?.find((day) => day.day === "MON");
    expect(monday?.meetings).toContain("MATH1010-001 09:00-10:15");
    const tuesday = result.facts.week?.find((day) => day.day === "TUE");
    expect(tuesday?.meetings.some((meeting) => meeting.startsWith("MATH1010-001"))).toBe(false);
    expect(result.facts.conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ a: "CISC3014-001", b: "MATH1010-001", overlap: "10:00-10:15" }),
      ]),
    );
  });

  it("asks for a section instead of choosing one", async () => {
    const result = await runPreviewTimetable(
      readyState(),
      { add: [{ code: "MATH1010", instructor: "HO SIU MING" }] },
      deps(),
    );
    expect(result).toMatchObject({
      status: "needs_section",
      courseCode: "MATH1010",
      instructor: "HO SIU MING",
      options: [
        { section: "001", meetings: ["MON 09:00-10:15 E22-3001", "WED 09:00-10:15 E22-3001"] },
        { section: "002", meetings: ["MON 14:00-15:15 E22-3001", "WED 14:00-15:15 E22-3001"] },
        { section: "003", meetings: ["SAT 09:00-12:00 E22-3001"] },
      ],
    });
  });

  it("previews a single-section course without asking", async () => {
    const singleSection: AssistantCourseSectionsOutput = {
      courseCode: "STAT1001",
      instructor: "LEE KA",
      courseUrl: "https://umeh.top/course/STAT1001",
      sections: [
        {
          section: "001",
          courseUrl: "https://umeh.top/course/STAT1001",
          schedules: [{ weekday: "FRI", startTime: "09:00", endTime: "10:15", location: "E11-1001" }],
        },
      ],
      sectionDataComplete: true,
    };
    const result = await runPreviewTimetable(
      readyState(),
      { add: [{ code: "STAT1001", instructor: "LEE KA" }] },
      deps({
        loadSections: async () => singleSection,
      }),
    );
    expect(result).toMatchObject({ status: "ready", kind: "hypothetical" });
    if (result.status !== "ready") return;
    expect(result.sections.some((section) => section.courseCode === "STAT1001" && section.origin === "added")).toBe(
      true,
    );
  });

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

  it("previews additions alone when there is no saved plan", async () => {
    const state: TimetableState = { status: "no_plan", currentTerm: { year: 2026, sem: 1 } };
    const result = await runPreviewTimetable(
      state,
      { add: [{ code: "MATH1010", instructor: "HO SIU MING", section: "001" }] },
      deps(),
    );
    expect(result).toMatchObject({
      status: "ready",
      kind: "hypothetical",
      plan: null,
      version: null,
      term: "2026/2027 AY Sem 1",
    });
  });

  it.each(["loading", "unavailable"] as const)("refuses to preview while the timetable is %s", async (timetable) => {
    const state: TimetableState = { status: timetable };
    const result = await runPreviewTimetable(
      state,
      { add: [{ code: "MATH1010", instructor: "HO SIU MING", section: "001" }] },
      deps(),
    );
    expect(result).toEqual({ status: "no_timetable", timetable });
  });

  it("returns no_timetable for a saved preview with no plan", async () => {
    const state: TimetableState = { status: "no_plan", currentTerm: { year: 2026, sem: 1 } };
    const result = await runPreviewTimetable(state, {}, deps());
    expect(result).toEqual({ status: "no_timetable", timetable: "no_plan" });
  });

  it("returns term_mismatch for a plan in another term", async () => {
    const result = await runPreviewTimetable(
      readyState(FIXTURE_PLAN.payload.sections, { year: 2025, sem: 2 }),
      {},
      deps(),
    );
    expect(result).toEqual({
      status: "term_mismatch",
      planTerm: "2025/2026 AY Sem 2",
      catalogTerm: "2026/2027 AY Sem 1",
    });
  });

  it("refuses more than 30 operations", async () => {
    const remove = Array.from({ length: 31 }, (_, index) => ({ code: `AAAA${1000 + index}` }));
    const result = await runPreviewTimetable(readyState(), { remove }, deps());
    expect(result).toEqual({ status: "invalid_request" });
  });

  it("returns temporarily_unavailable when catalog term loading throws", async () => {
    const result = await runPreviewTimetable(
      readyState(),
      {},
      deps({
        loadCatalogTerm: async () => {
          throw new Error("catalog down");
        },
      }),
    );
    expect(result).toEqual({ status: "temporarily_unavailable" });
  });

  it("round-trips every result through timetablePreviewResultSchema", async () => {
    const cases = [
      await runPreviewTimetable(readyState(), {}, deps()),
      await runPreviewTimetable(readyState(), { focusDay: "MON" }, deps()),
      await runPreviewTimetable(
        readyState(),
        { add: [{ code: "MATH1010", instructor: "HO SIU MING" }] },
        deps(),
      ),
      await runPreviewTimetable({ status: "loading" }, {}, deps()),
      await runPreviewTimetable(
        readyState(FIXTURE_PLAN.payload.sections, { year: 2025, sem: 2 }),
        {},
        deps(),
      ),
      await runPreviewTimetable(
        readyState(),
        { add: [{ code: "MATH1010", instructor: "NOBODY", section: "001" }] },
        deps(),
      ),
      await runPreviewTimetable(readyState(), { remove: [{ code: "ECON1001" }] }, deps()),
      { status: "no_pasted_timetable" as const },
      { status: "nothing_to_import" as const, unresolved: [{ label: "ECON1001-003", reason: "not_offered" as const }] },
      { status: "too_many_sections" as const, count: 31, limit: 30 },
      { status: "invalid_request" as const },
      { status: "temporarily_unavailable" as const },
    ];
    for (const value of cases) {
      expect(timetablePreviewResultSchema.parse(value)).toEqual(value);
    }
  });

  it("carries an edit proposal built on the live plan version", async () => {
    const state = readyState();
    const result = await runPreviewTimetable(
      state,
      { add: [{ code: "MATH1010", instructor: "HO SIU MING", section: "001" }] },
      deps(),
    );
    if (result.status !== "ready") throw new Error(`expected ready, got ${result.status}`);
    expect(result.proposal).toMatchObject({
      kind: "edit",
      baseVersion: state.status === "ready" ? state.version : "",
      unresolved: [],
    });
    expect(result.proposal?.operations).toEqual([
      { type: "add", section: expect.objectContaining({ courseCode: "MATH1010", section: "001" }) },
    ]);
    expect(result.leaving).toEqual(["MATH1010-002"]);
  });

  it("proposes dropping a course", async () => {
    const result = await runPreviewTimetable(readyState(), { remove: [{ code: "econ1001" }] }, deps());
    if (result.status !== "ready") throw new Error(`expected ready, got ${result.status}`);
    expect(result.kind).toBe("hypothetical");
    expect(result.leaving).toEqual(["ECON1001-001"]);
    expect(result.sections.some((section) => section.courseCode === "ECON1001")).toBe(false);
    expect(result.proposal?.operations).toEqual([{ type: "remove", courseCode: "ECON1001" }]);
  });

  it("lists a course to drop that is not in the plan", async () => {
    const result = await runPreviewTimetable(readyState(), { remove: [{ code: "ACCT1000" }] }, deps());
    if (result.status !== "ready") throw new Error(`expected ready, got ${result.status}`);
    expect(result.proposal?.unresolved).toEqual([{ label: "ACCT1000", reason: "not_in_plan" }]);
    expect(result.leaving).toEqual([]);
  });

  describe("pasted import", () => {
    const pasted: ImportPair[] = [
      { courseCode: "CISC3001", section: "001" },
      { courseCode: "ECON1001", section: "003" },
    ];
    const imported = normalizePlanSection({
      courseCode: "CISC3001",
      prof: "LEE",
      section: "001",
      schedules: [{ date: "SAT", time: "09:00-12:00", location: "E11-1001" }],
    });
    const resolution = (resolved = [imported]): ImportResolution => ({
      term: { year: 2026, sem: 1 },
      resolved,
      notOffered: [{ courseCode: "ECON1001", section: "003" }],
      duplicates: [],
      noMeetingTimes: [],
    });

    it("resolves the pasted pairs, not tool arguments", async () => {
      const resolveImport = vi.fn(async () => resolution());
      const result = await runPreviewTimetable(
        readyState(),
        { source: "pasted_import" },
        deps({ resolveImport }),
        pasted,
      );
      expect(resolveImport).toHaveBeenCalledWith(pasted, { year: 2026, sem: 1 });
      if (result.status !== "ready") throw new Error(`expected ready, got ${result.status}`);
      expect(result.proposal).toMatchObject({
        kind: "import",
        operations: [{ type: "import", sections: [imported] }],
        unresolved: [{ label: "ECON1001-003", reason: "not_offered" }],
      });
      expect(result.leaving).toHaveLength(FIXTURE_PLAN.payload.sections.length);
    });

    it("says when nothing was pasted", async () => {
      const result = await runPreviewTimetable(readyState(), { source: "pasted_import" }, deps(), []);
      expect(result).toEqual({ status: "no_pasted_timetable" });
    });

    it("refuses an import mixed with edits", async () => {
      const result = await runPreviewTimetable(
        readyState(),
        { source: "pasted_import", remove: [{ code: "ECON1001" }] },
        deps({ resolveImport: async () => resolution() }),
        pasted,
      );
      expect(result).toEqual({ status: "invalid_request" });
    });

    it("never proposes an empty import", async () => {
      const result = await runPreviewTimetable(
        readyState(),
        { source: "pasted_import" },
        deps({ resolveImport: async () => resolution([]) }),
        pasted,
      );
      expect(result).toEqual({
        status: "nothing_to_import",
        unresolved: [{ label: "ECON1001-003", reason: "not_offered" }],
      });
    });

    it("reports a catalogue failure as temporarily unavailable", async () => {
      const result = await runPreviewTimetable(
        readyState(),
        { source: "pasted_import" },
        deps({
          resolveImport: async () => {
            throw new Error("catalog down");
          },
        }),
        pasted,
      );
      expect(result).toEqual({ status: "temporarily_unavailable" });
    });

    it("refuses a result over the plan limit", async () => {
      const many = Array.from({ length: 31 }, (_, index) =>
        normalizePlanSection({
          courseCode: `AAAA${1000 + index}`,
          prof: "X",
          section: "001",
          schedules: [{ date: "MON", time: "08:00-08:30", location: "" }],
        }),
      );
      const result = await runPreviewTimetable(
        { status: "no_plan", currentTerm: { year: 2026, sem: 1 } },
        { source: "pasted_import" },
        deps({ resolveImport: async () => resolution(many) }),
        pasted,
      );
      expect(result).toEqual({ status: "too_many_sections", count: 31, limit: 30 });
    });

    it("imports into no plan with an empty base version", async () => {
      const result = await runPreviewTimetable(
        { status: "no_plan", currentTerm: { year: 2026, sem: 1 } },
        { source: "pasted_import" },
        deps({ resolveImport: async () => resolution() }),
        pasted,
      );
      if (result.status !== "ready") throw new Error(`expected ready, got ${result.status}`);
      expect(result.version).toBeNull();
      expect(result.proposal?.baseVersion).toBe(planVersion([]));
    });
  });
});

describe("parseTimetablePreviewResult", () => {
  it("parses malformed content as malformed", () => {
    expect(parseTimetablePreviewResult("{not json")).toEqual({ kind: "malformed" });
    expect(parseTimetablePreviewResult('{"status":"ready","extra":1}')).toEqual({ kind: "malformed" });
  });
});

describe("previewTimetableParameters", () => {
  it("accepts 30 additions, removals and a pasted import source", () => {
    const add = Array.from({ length: 30 }, () => ({ code: "MATH1010", instructor: "HO SIU MING", section: "001" }));
    expect(previewTimetableParameters.safeParse({ add }).success).toBe(true);
    expect(previewTimetableParameters.safeParse({ remove: [{ code: "ECON1001" }] }).success).toBe(true);
    expect(previewTimetableParameters.safeParse({ source: "pasted_import" }).success).toBe(true);
    expect(previewTimetableParameters.safeParse({ source: "paste" }).success).toBe(false);
  });

  it("allows up to three additions", () => {
    expect(
      previewTimetableParameters.safeParse({
        add: [
          { code: "MATH1010", instructor: "HO SIU MING", section: "001" },
          { code: "MATH1010", instructor: "HO SIU MING", section: "002" },
          { code: "MATH1010", instructor: "HO SIU MING", section: "003" },
        ],
      }).success,
    ).toBe(true);
  });
});
