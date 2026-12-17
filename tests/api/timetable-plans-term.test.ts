import { beforeEach, describe, expect, it, vi } from "vitest";

const { authMock, eqCalls } = vi.hoisted(() => ({
  authMock: vi.fn(),
  eqCalls: [] as Array<[string, unknown]>,
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: authMock }));
vi.mock("@/lib/config/app-config", () => ({
  getAppConfig: vi.fn(async () => ({
    currentYear: 2026,
    currentSem: 2,
    isPreenrollmentOpen: false,
    databaseLastUpdate: null,
    updatedAt: null,
    updatedBy: null,
  })),
}));
vi.mock("@/lib/supabase/admin", () => {
  const query: Record<string, unknown> = {};
  query.select = () => query;
  query.order = () => query;
  query.eq = (column: string, value: unknown) => {
    eqCalls.push([column, value]);
    return query;
  };
  query.then = (resolve: (value: unknown) => unknown) => resolve({ data: [], error: null });
  return { default: { from: () => query } };
});

import { GET } from "@/app/api/timetable/plans/route";

describe("timetable plan list term", () => {
  beforeEach(() => {
    eqCalls.length = 0;
    authMock.mockResolvedValue({ userId: "user_1" });
  });

  it("lists the app_config term and returns it when no term is requested", async () => {
    const response = await GET(new Request("http://localhost/api/timetable/plans"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ plans: [], currentTerm: { year: 2026, sem: 2 } });
    expect(eqCalls).toEqual([
      ["owner_clerk_id", "user_1"],
      ["year", 2026],
      ["sem", 2],
    ]);
  });

  it("keeps an explicit term filter", async () => {
    const response = await GET(new Request("http://localhost/api/timetable/plans?year=2025&sem=1"));
    expect(await response.json()).toEqual({ plans: [], currentTerm: { year: 2026, sem: 2 } });
    expect(eqCalls).toEqual([
      ["owner_clerk_id", "user_1"],
      ["year", 2025],
      ["sem", 1],
    ]);
  });

  it("filters by year only and still returns the config term", async () => {
    const response = await GET(new Request("http://localhost/api/timetable/plans?year=2025"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ plans: [], currentTerm: { year: 2026, sem: 2 } });
    expect(eqCalls).toEqual([
      ["owner_clerk_id", "user_1"],
      ["year", 2025],
    ]);
  });

  it("rejects a non-numeric year instead of listing every term", async () => {
    const response = await GET(new Request("http://localhost/api/timetable/plans?year=abc"));
    expect(response.status).toBe(400);
    expect(eqCalls).toEqual([]);
    expect(await response.json()).toEqual({
      error: { code: "invalid_request", message: "Invalid year" },
    });
  });
});
