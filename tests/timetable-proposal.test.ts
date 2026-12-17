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