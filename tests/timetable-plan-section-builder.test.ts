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
