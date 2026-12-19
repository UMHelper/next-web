import { describe, expect, it } from "vitest";

import { buildAssistantReportTranscript } from "@/lib/assistant/report-transcript";

describe("buildAssistantReportTranscript", () => {
  it("caps text and omits system messages", () => {
    const snapshot = buildAssistantReportTranscript([
      { role: "system", content: "secret system" },
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi there", toolCalls: [{ function: { name: "get_course" } }] },
      { role: "tool", name: "get_course", content: '{"code":"ACCT1000"}' },
    ]);

    expect(snapshot.some((row) => row.role === "system")).toBe(false);
    expect(snapshot[0]).toMatchObject({ role: "user", text: "hello" });
    expect(snapshot[1]?.toolCalls).toEqual(["get_course"]);
    expect(JSON.stringify(snapshot).length).toBeLessThanOrEqual(64 * 1024);
  });
});