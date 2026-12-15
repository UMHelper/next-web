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