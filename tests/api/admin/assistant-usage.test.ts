import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const { requireAdmin, readAssistantUsageSummary } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  readAssistantUsageSummary: vi.fn(),
}));

vi.mock("@/lib/admin-auth", () => ({ requireAdmin }));
vi.mock("@/lib/assistant/usage", () => ({ readAssistantUsageSummary }));

import { GET } from "@/app/api/admin/assistant/usage/route";

const summary = {
  generatedAt: "2026-10-28T12:00:00.000Z",
  timezone: "Asia/Macau" as const,
  recording: { status: "live" as const },
  limits: { perHour: 30, perDay: 200 },
  current: { chargedTurnsHour: 2, chargedTurnsDay: 5, denialsToday: 0 },
  totals: {
    unfinishedRuns: 1,
    completed: 4,
    providerErrors: 1,
    clientAborted: 0,
    executionLimit: 0,
    denied: 0,
    rejected: 0,
    inputTokens: 1_000,
    cachedInputTokens: 500,
    outputTokens: 100,
    modelMs: 4_000,
  },
  product: {
    uniqueUsers: 2,
    returningUsers: 0,
    threadsTotal: 2,
    threadsMultiRun: 0,
    clientAborted: 0,
    executionLimit: 0,
    durationP50Ms: 2_000,
    durationP95Ms: 3_000,
    cacheHitRate: 0.5,
    providerErrors24h: 0,
  },
  learning: {
    firstTextP50Ms: null,
    firstTextP95Ms: null,
    firstActivityP50Ms: null,
    firstActivityP95Ms: null,
    completedNoText: 0,
    replayRuns: 0,
    continuationRuns: 0,
    toolRunCounts: {},
    outcomeTotals: {},
  },
  daily: [],
  hourly: [],
  cost: { estimate: true, configured: false, currency: "USD" },
};

const usageRequest = (days?: string) =>
  new Request(
    `http://localhost/api/admin/assistant/usage${days == null ? "" : `?days=${encodeURIComponent(days)}`}`,
  );

describe("/api/admin/assistant/usage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue({ ok: true, session: { userId: "user_admin", isPlatformAdmin: false } });
    readAssistantUsageSummary.mockResolvedValue(summary);
  });

  it("requires an admin", async () => {
    requireAdmin.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: { code: "forbidden" } }, { status: 403 }),
    });

    const response = await GET(usageRequest());

    expect(response.status).toBe(403);
    expect(readAssistantUsageSummary).not.toHaveBeenCalled();
  });

  it("returns aggregates without caching", async () => {
    const response = await GET(usageRequest());

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual(summary);
    expect(requireAdmin).toHaveBeenCalledWith();
    expect(readAssistantUsageSummary).toHaveBeenCalledWith(expect.any(Date), { days: 14 });
  });

  it("forwards allowed day windows and falls back to 14", async () => {
    await GET(usageRequest("30"));
    expect(readAssistantUsageSummary).toHaveBeenLastCalledWith(expect.any(Date), { days: 30 });

    await GET(usageRequest("999"));
    expect(readAssistantUsageSummary).toHaveBeenLastCalledWith(expect.any(Date), { days: 14 });
  });

  it("does not leak per-user identifiers", async () => {
    const body = JSON.stringify(await (await GET(usageRequest())).json());
    for (const forbidden of ["user_hash", "thread_hash", "turn_key", "user_1"]) {
      expect(body).not.toContain(forbidden);
    }
  });
});
