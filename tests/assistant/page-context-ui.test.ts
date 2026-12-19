import { describe, expect, it } from "vitest";

import { assistantPageChip, planTooltipCopy } from "@/lib/assistant/page-context-ui";

describe("assistantPageChip", () => {
  it("omits the chip on the timetable page", () => {
    expect(assistantPageChip({ page: "timetable" })).toBeNull();
  });

  it("names a course page", () => {
    expect(assistantPageChip({ page: "course", courseCode: "CISC3014" })).toMatchObject({
      primaryEn: "Course CISC3014",
    });
  });
});

describe("planTooltipCopy", () => {
  it("mentions other saved plans when present", () => {
    const copy = planTooltipCopy({ planName: "Plan A", otherPlansThisTerm: 2 });
    expect(copy.en).toMatch(/Plan A/);
    expect(copy.en).toMatch(/2 other timetables/);
    expect(copy.zh).toMatch(/2 個其他課表方案/);
    expect(copy.en).toMatch(/Clash and fit answers/);
  });
});