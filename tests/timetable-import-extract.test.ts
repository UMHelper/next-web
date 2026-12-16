import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { extractImportPairs, extractImportTerm, importRequestSchema } from "@/lib/timetable/import";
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
    for (const personal of ["LEONG KIT YEE", "DC123456", "dc123456", "Computer Science", "E11-1001"]) {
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

  it("reads a real redacted SI WEB paste", () => {
    const text = readFileSync("tests/fixtures/siweb-timetable-real.txt", "utf8");
    expect(extractImportPairs(text).pairs).toEqual([
      { courseCode: "CSCI2005", section: "001" },
      { courseCode: "CSCI3023", section: "001" },
      { courseCode: "CSCI3000", section: "001" },
      { courseCode: "CSCI2006", section: "001" },
      { courseCode: "GEGA1006", section: "004" },
    ]);
  });
});

describe("extractImportTerm", () => {
  it("reads the class timetable's semester, not the exam timetable's", () => {
    const text = readFileSync("tests/fixtures/siweb-timetable-real.txt", "utf8");
    expect(extractImportTerm(text)).toEqual({ year: 2026, sem: 2 });
  });

  it("returns null when the paste has no class timetable heading", () => {
    expect(extractImportTerm("Final Examination Timetable (1st Semester of Academic Year 2026/2027)")).toBeNull();
    expect(extractImportTerm(SIWEB_TIMETABLE_SAMPLE)).toBeNull();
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