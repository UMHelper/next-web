import { describe, expect, it } from "vitest";

import { starterPromptsForPage } from "@/lib/assistant/starter-prompts";

describe("starterPromptsForPage", () => {
  it("returns timetable preview starters when the plan is empty", () => {
    const starters = starterPromptsForPage(
      { page: "timetable" },
      { hasActivePlan: true, planEmpty: true, planName: "Plan A" },
    );
    expect(starters[0]?.id).toBe("timetable_preview_course");
  });

  it("returns course-specific starters on a course page", () => {
    const starters = starterPromptsForPage({ page: "course", courseCode: "ACCT1000" });
    expect(starters.some((row) => row.id === "course_worth")).toBe(true);
    expect(starters.some((row) => row.message.includes("this course"))).toBe(true);
  });

  it("does not mention ACCT1000 on the home page", () => {
    const starters = starterPromptsForPage({ page: "home" });
    expect(starters.join(" ")).not.toMatch(/ACCT1000/);
  });
});