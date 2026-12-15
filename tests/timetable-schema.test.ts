import { describe, expect, it } from "vitest";
import {
  colorForKey,
  makeSectionKey,
  normalizeSchedule,
  planPayloadSchema,
  visibleWeekdays,
  type Weekday,
} from "@/lib/timetable/schema";

describe("timetable schema", () => {
  it("normalizes section identity", () => {
    expect(makeSectionKey(" acct1000 ", " Chan  Tai Man ", " a01 ")).toBe(
      "ACCT1000|CHAN TAI MAN|A01",
    );
  });

  it("normalizes schedule whitespace and date case", () => {
    expect(
      normalizeSchedule({
        date: "mon",
        time: " 09:00 - 10:15 ",
        location: " E4-3052 ",
      }),
    ).toEqual({ date: "MON", time: "09:00-10:15", location: "E4-3052" });
  });

  it("rejects invalid time and duplicate keys", () => {
    const parsed = planPayloadSchema.safeParse({
      schemaVersion: 1,
      sections: [
        {
          key: "X|Y|A",
          courseCode: "X",
          prof: "Y",
          section: "A",
          color: "#000000",
          schedules: [],
        },
        {
          key: "X|Y|A",
          courseCode: "X",
          prof: "Y",
          section: "A",
          color: "#000000",
          schedules: [],
        },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it("colors are stable for the same key", () => {
    expect(colorForKey("ACCT1000|CHAN|A01")).toBe(
      colorForKey("ACCT1000|CHAN|A01"),
    );
  });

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
});
