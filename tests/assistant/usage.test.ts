import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/assistant/settings", () => ({
  resolveAssistantConfig: async () => ({ ratePerHour: 30, ratePerDay: 200 }),
}));
vi.mock("@/lib/supabase/admin", () => ({ default: { from, rpc } }));

import { parseAssistantUsageDays } from "@/lib/assistant/usage-shared";
import { estimateUsageCost, readAssistantUsageSummary } from "@/lib/assistant/usage";

function countQuery(result: {
  count: number | null;
  error: { message: string; code?: string } | null;
}) {
  const builder = {
    select: () => builder,
    gte: () => builder,
    eq: () => builder,
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve),
  };
  return builder;
}

const productRow = {
  unique_users: 5,
  returning_users: 2,
  threads_total: 6,
  threads_multi_run: 3,
  client_aborted: 1,
  execution_limit: 0,
  duration_p50_ms: 3_000,
  duration_p95_ms: 6_000,
  input_tokens: 10_000,
  cached_input_tokens: 7_000,
  provider_errors_24h: 1,
};

const dailyRow = (overrides: Record<string, unknown> = {}) => ({
  day: "2026-10-27",
  accepted: 4,
  completed: 3,
  provider_errors: 1,
  client_aborted: 0,
  execution_limit: 0,
  denied: 2,
  rejected: 0,
  input_tokens: 1_000,
  cached_input_tokens: 400,
  output_tokens: 100,
  model_ms: 9_000,
  steps: 6,
  tool_calls: 4,
  ...overrides,
});

const learningRow = {
  first_text_p50_ms: 2_000,
  first_text_p95_ms: 5_000,
  first_activity_p50_ms: 500,
  first_activity_p95_ms: 1_500,
  completed_no_text: 1,
  replay_runs: 2,
  continuation_runs: 3,
  tool_run_counts: { get_course: 4 },
  outcome_totals: { ok: 5, not_found: 1 },
};

function mockRpc(payload: {
  daily?: unknown[];
  product?: unknown[];
  learning?: unknown[];
  hourly?: unknown[];
  error?: { message: string; code?: string } | null;
}) {
  rpc.mockImplementation((name: string) => {
    if (payload.error) return { data: null, error: payload.error };
    if (name === "assistant_usage_daily") {
      return { data: payload.daily ?? [], error: null };
    }
    if (name === "assistant_usage_product_stats") {
      return { data: payload.product ?? [productRow], error: null };
    }
    if (name === "assistant_usage_learning_stats") {
      return { data: payload.learning ?? [learningRow], error: null };
    }
    if (name === "assistant_usage_hourly") {
      return { data: payload.hourly ?? [], error: null };
    }
    return { data: [], error: null };
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRpc({});
  from.mockImplementation(() => countQuery({ count: 0, error: null }));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("estimateUsageCost", () => {
  const tokens = { inputTokens: 1_000_000, cachedInputTokens: 400_000, outputTokens: 100_000 };

  it("returns null when input or output pricing is missing", () => {
    expect(
      estimateUsageCost(tokens, { inputPerMTok: null, cachedInputPerMTok: null, outputPerMTok: 8 }),
    ).toBeNull();
    expect(
      estimateUsageCost(tokens, { inputPerMTok: 2, cachedInputPerMTok: null, outputPerMTok: null }),
    ).toBeNull();
  });

  it("returns null when the provider did not report tokens", () => {
    expect(
      estimateUsageCost(
        { inputTokens: null, outputTokens: 100 },
        { inputPerMTok: 2, cachedInputPerMTok: null, outputPerMTok: 8 },
      ),
    ).toBeNull();
  });

  it("prices cached input separately from fresh input", () => {
    const cost = estimateUsageCost(tokens, {
      inputPerMTok: 2,
      cachedInputPerMTok: 0.5,
      outputPerMTok: 8,
    });
    expect(cost).toBeCloseTo(1.2 + 0.2 + 0.8, 6);
  });

  it("charges cached tokens at the input price when no cached price is set", () => {
    const cost = estimateUsageCost(tokens, {
      inputPerMTok: 2,
      cachedInputPerMTok: null,
      outputPerMTok: 8,
    });
    expect(cost).toBeCloseTo(2 + 0.8, 6);
  });
});

describe("parseAssistantUsageDays", () => {
  it("allows 7, 14, and 30 and defaults everything else to 14", () => {
    expect(parseAssistantUsageDays(7)).toBe(7);
    expect(parseAssistantUsageDays("30")).toBe(30);
    expect(parseAssistantUsageDays(999)).toBe(14);
    expect(parseAssistantUsageDays(undefined)).toBe(14);
  });
});

describe("readAssistantUsageSummary", () => {
  it("passes the requested day window to the daily and product RPCs", async () => {
    await readAssistantUsageSummary(new Date("2026-10-28T12:00:00.000Z"), { days: 30 });
    expect(rpc).toHaveBeenCalledWith("assistant_usage_daily", { target_days: 30 });
    expect(rpc).toHaveBeenCalledWith("assistant_usage_product_stats", { target_days: 30 });
    expect(rpc).toHaveBeenCalledWith("assistant_usage_learning_stats", { target_days: 30 });
    expect(rpc).toHaveBeenCalledWith("assistant_usage_hourly", { target_hours: 48 });
  });

  it("groups daily rows and totals measured tokens", async () => {
    mockRpc({
      daily: [
        dailyRow(),
        dailyRow({
          day: "2026-10-28",
          accepted: 1,
          completed: 1,
          provider_errors: 0,
          denied: 0,
          input_tokens: null,
          cached_input_tokens: null,
          output_tokens: null,
        }),
      ],
    });
    const counts = [6, 20, 3];
    from.mockImplementation(() => countQuery({ count: counts.shift() ?? 0, error: null }));

    const summary = await readAssistantUsageSummary(new Date("2026-10-28T12:00:00.000Z"));

    expect(summary.limits).toEqual({ perHour: 30, perDay: 200 });
    expect(summary.current).toEqual({ chargedTurnsHour: 6, chargedTurnsDay: 20, denialsToday: 3 });
    expect(summary.daily).toHaveLength(2);
    expect(summary.daily[0]).toMatchObject({ day: "2026-10-27", accepted: 4, providerErrors: 1, denied: 2 });
    expect(summary.daily[1]).toMatchObject({
      day: "2026-10-28",
      isPartial: true,
      inputTokens: null,
      estimatedCostUsd: null,
    });
    expect(summary.totals).toMatchObject({
      unfinishedRuns: 5,
      completed: 4,
      providerErrors: 1,
      denied: 2,
      rejected: 0,
      inputTokens: 1_000,
      outputTokens: 100,
    });
    expect(summary.product).toMatchObject({
      uniqueUsers: 5,
      returningUsers: 2,
      cacheHitRate: 0.7,
    });
    expect(summary.learning).toMatchObject({
      firstTextP50Ms: 2_000,
      completedNoText: 1,
      toolRunCounts: { get_course: 4 },
    });
    expect(summary.generatedAt).toBe("2026-10-28T12:00:00.000Z");
    expect(summary.recording).toEqual({ status: "live" });
  });

  it("counts quota denials from Macau midnight", async () => {
    const sinceIso: string[] = [];
    from.mockImplementation(() => {
      const builder = {
        select: () => builder,
        gte: (_column: string, since: string) => {
          sinceIso.push(since);
          return builder;
        },
        eq: () => builder,
        then: (resolve: (value: unknown) => unknown) => Promise.resolve({ count: 0, error: null }).then(resolve),
      };
      return builder;
    });

    await readAssistantUsageSummary(new Date("2026-12-18T20:00:00.000Z"));

    expect(sinceIso).toContain("2026-12-18T16:00:00.000Z");
  });

  it("reports dev quota bypass when DISABLE_RATE_LIMIT is on", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DISABLE_RATE_LIMIT", "1");

    const summary = await readAssistantUsageSummary();

    expect(summary.recording).toEqual({ status: "dev_quota_bypass" });
  });

  it("reports preview readonly when PREVIEW_DB_READONLY is on", async () => {
    vi.stubEnv("PREVIEW_DB_READONLY", "1");

    const summary = await readAssistantUsageSummary();

    expect(summary.recording).toEqual({ status: "preview_readonly" });
  });

  it("marks cost as an estimate and reports whether pricing is configured", async () => {
    vi.stubEnv("AI_PRICE_INPUT_PER_MTOK", "2");
    vi.stubEnv("AI_PRICE_CACHED_INPUT_PER_MTOK", "0.5");
    vi.stubEnv("AI_PRICE_OUTPUT_PER_MTOK", "8");
    mockRpc({ daily: [dailyRow()] });

    const summary = await readAssistantUsageSummary();

    expect(summary.cost).toEqual({ estimate: true, configured: true, currency: "USD" });
    expect(summary.daily[0].estimatedCostUsd).not.toBeNull();
  });

  it("keeps tokens but null cost when pricing is absent", async () => {
    mockRpc({ daily: [dailyRow()] });

    const summary = await readAssistantUsageSummary();

    expect(summary.cost).toEqual({ estimate: true, configured: false, currency: "USD" });
    expect(summary.daily[0].inputTokens).toBe(1_000);
    expect(summary.daily[0].estimatedCostUsd).toBeNull();
  });

  it("returns an empty table instead of throwing when the RPC fails", async () => {
    mockRpc({ error: { message: "db down" } });

    const summary = await readAssistantUsageSummary();

    expect(summary.daily).toEqual([]);
    expect(summary.error).toBe("usage_unavailable");
    expect(summary.limits.perHour).toBe(30);
  });

  it("reports usage_schema_missing when the RPC returns a missing-schema code", async () => {
    mockRpc({ error: { message: "function not found", code: "PGRST202" } });

    const summary = await readAssistantUsageSummary();

    expect(summary.error).toBe("usage_schema_missing");
  });

  it("reports usage_schema_missing when a usage table is missing", async () => {
    from.mockImplementation(() =>
      countQuery({ count: 0, error: { message: "relation does not exist", code: "42P01" } }),
    );

    const summary = await readAssistantUsageSummary();

    expect(summary.error).toBe("usage_schema_missing");
  });

  it("exposes only pseudonymous aggregates", async () => {
    mockRpc({ daily: [dailyRow()] });
    const serialized = JSON.stringify(await readAssistantUsageSummary());

    for (const forbidden of ["user_hash", "thread_hash", "turn_key", "prompt", "reply", "content"]) {
      expect(serialized).not.toContain(forbidden);
    }
  });
});
