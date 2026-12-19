import { describe, expect, it } from "vitest";

import {
  formatDatabaseLastUpdateLabel,
  macauCalendarDate,
  macauStartOfDay,
  parseMacauDateMidnight,
} from "@/lib/time/macau";

describe("Macau calendar dates", () => {
  it("formats the calendar day in Asia/Macau", () => {
    const date = new Date("2026-01-14T22:00:00.000Z");
    expect(macauCalendarDate(date)).toBe("2026-01-15");
  });

  it("labels stored dates and handles unknown values", () => {
    expect(formatDatabaseLastUpdateLabel("2026-09-01")).toBe("2026-09-01");
    expect(formatDatabaseLastUpdateLabel(null)).toBe("Unknown");
    expect(formatDatabaseLastUpdateLabel("bad")).toBe("Unknown");
  });

  it("parses stored dates as midnight in Macau", () => {
    expect(parseMacauDateMidnight("2026-09-01")?.toISOString()).toBe("2026-08-31T16:00:00.000Z");
  });

  it("returns Macau midnight for a calendar day containing the instant", () => {
    expect(macauStartOfDay(new Date("2026-12-18T20:00:00.000Z")).toISOString()).toBe(
      "2026-12-18T16:00:00.000Z",
    );
  });
});
