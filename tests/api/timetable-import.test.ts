import { beforeEach, describe, expect, it, vi } from "vitest";

const { authMock, rateMock, resolveMock } = vi.hoisted(() => ({
  authMock: vi.fn(),
  rateMock: vi.fn(),
  resolveMock: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: authMock }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: rateMock }));
vi.mock("@/lib/config/app-config", () => ({
  getAppConfig: vi.fn(async () => ({ currentYear: 2026, currentSem: 2 })),
}));
vi.mock("@/lib/timetable/import-resolve", () => ({ resolveImportPairs: resolveMock }));

import { POST } from "@/app/api/timetable/import/route";

const post = (body: unknown) =>
  POST(
    new Request("http://localhost/api/timetable/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

const pair = { courseCode: "CISC3001", section: "001" };

describe("timetable import API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.mockResolvedValue({ userId: "user_1" });
    rateMock.mockResolvedValue({ allowed: true, remaining: 1, retryAfter: 0 });
    resolveMock.mockResolvedValue({
      term: { year: 2026, sem: 2 },
      resolved: [],
      notOffered: [pair],
      duplicates: [],
      noMeetingTimes: [],
    });
  });

  it("requires sign-in", async () => {
    authMock.mockResolvedValue({ userId: null });
    expect((await post({ pairs: [pair] })).status).toBe(401);
    expect(resolveMock).not.toHaveBeenCalled();
  });

  it("resolves pairs against the app_config term", async () => {
    const response = await post({ pairs: [pair] });
    expect(response.status).toBe(200);
    expect(resolveMock).toHaveBeenCalledWith([pair], { year: 2026, sem: 2 });
    expect(await response.json()).toMatchObject({ notOffered: [pair] });
  });

  it("refuses anything besides pairs", async () => {
    const response = await post({ pairs: [pair], text: "CHAN TAI MAN DC123456" });
    expect(response.status).toBe(422);
    expect(resolveMock).not.toHaveBeenCalled();
  });

  it("refuses more pairs than a plan can hold", async () => {
    const pairs = Array.from({ length: 31 }, (_, index) => ({
      courseCode: `AAAA${1000 + index}`,
      section: "001",
    }));
    expect((await post({ pairs })).status).toBe(422);
  });

  it("rate limits", async () => {
    rateMock.mockResolvedValue({ allowed: false, remaining: 0, retryAfter: 60 });
    expect((await post({ pairs: [pair] })).status).toBe(429);
  });

  it("reports an unavailable catalogue", async () => {
    resolveMock.mockRejectedValue(new Error("down"));
    expect((await post({ pairs: [pair] })).status).toBe(503);
  });
});