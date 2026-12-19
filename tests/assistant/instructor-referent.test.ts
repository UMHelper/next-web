import { describe, expect, it } from "vitest";

import { bindInstructorName, refersToPageInstructor } from "@/lib/assistant/instructor-referent";

describe("instructor referent", () => {
  it("detects this instructor phrasing", () => {
    expect(refersToPageInstructor("How do students rate this instructor?")).toBe(true);
    expect(refersToPageInstructor("這位老師好嗎？")).toBe(true);
  });

  it("binds to the instructor page context", () => {
    const page = { page: "instructor" as const, instructor: "CHAN TAI MAN" };
    expect(
      bindInstructorName(page, "Which courses does this instructor teach?", undefined),
    ).toBe("CHAN TAI MAN");
  });

  it("does not override when the model already named someone else", () => {
    const page = { page: "instructor" as const, instructor: "CHAN TAI MAN" };
    expect(
      bindInstructorName(page, "Tell me about this instructor", "LEE SIU MING"),
    ).toBeUndefined();
  });
});