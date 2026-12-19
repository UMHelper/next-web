import { describe, expect, it } from "vitest";

import { classifyToolOutcome } from "@/lib/assistant/tool-outcome";

describe("classifyToolOutcome", () => {
  it("maps allowlisted errors and statuses", () => {
    expect(classifyToolOutcome("get_course", { error: "not_found" })).toBe("not_found");
    expect(classifyToolOutcome("discover_course_candidates", { error: "invalid_request" })).toBe(
      "invalid_request",
    );
    expect(classifyToolOutcome("get_course", { status: "needs_clarification" })).toBe("needs_clarification");
    expect(classifyToolOutcome("navigate", { status: "not_found" })).toBe("not_found");
  });

  it("treats empty catalog search as empty", () => {
    expect(classifyToolOutcome("search_catalog", { courses: [], totalCount: 0 })).toBe("empty");
  });

  it("defaults unknown shapes to ok", () => {
    expect(classifyToolOutcome("get_course", { code: "ACCT1000" })).toBe("ok");
  });
});