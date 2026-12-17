import { describe, expect, it } from "vitest";

import {
  detectPastedTimetable,
  parsePastedImport,
  pastedImportDigest,
  serializePastedImport,
} from "@/lib/assistant/pasted-import";
import { SIWEB_SAMPLE_PAIRS, SIWEB_TIMETABLE_SAMPLE } from "@/tests/fixtures/siweb-timetable";

describe("detectPastedTimetable", () => {
  it("detects a timetable paste and keeps only pairs", () => {
    const pairs = detectPastedTimetable(SIWEB_TIMETABLE_SAMPLE);
    expect(pairs).toEqual(SIWEB_SAMPLE_PAIRS);
    expect(JSON.stringify(pairs)).not.toMatch(/LEONG KIT YEE|DC123456|dc123456/);
  });

  it("ignores short or single-course text", () => {
    expect(detectPastedTimetable("CISC3001 (001) and GEST1000 (002)")).toBeNull();
    expect(detectPastedTimetable("line one\nCISC3001 (001)\nline three")).toBeNull();
    expect(detectPastedTimetable("Is CISC3001 hard?")).toBeNull();
  });

  it("accepts three lines with two pairs", () => {
    expect(detectPastedTimetable("Timetable\nCISC3001 (001)\nGEST1000 (002)")).toEqual([
      { courseCode: "CISC3001", section: "001" },
      { courseCode: "GEST1000", section: "002" },
    ]);
  });
});

describe("pasted import context value", () => {
  it("round-trips pairs", () => {
    expect(parsePastedImport(serializePastedImport(SIWEB_SAMPLE_PAIRS))).toEqual(SIWEB_SAMPLE_PAIRS);
  });

  it("treats missing or malformed values as no paste", () => {
    expect(parsePastedImport(undefined)).toEqual([]);
    expect(parsePastedImport("{not json")).toEqual([]);
    expect(parsePastedImport(JSON.stringify({ v: 1, pairs: [{ courseCode: "x", section: "1" }] }))).toEqual([]);
    expect(parsePastedImport(JSON.stringify({ v: 1, pairs: [], text: "raw" }))).toEqual([]);
  });

  it("shows the model only a count", () => {
    const digest = pastedImportDigest(SIWEB_SAMPLE_PAIRS);
    expect(JSON.parse(digest)).toEqual({ available: true, sections: 3 });
    expect(digest).not.toContain("CISC3001");
  });
});
