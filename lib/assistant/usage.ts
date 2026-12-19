import "server-only";

import { readAssistantConfig } from "@/lib/assistant/config";
import { resolveAssistantConfig } from "@/lib/assistant/settings";
import {
  ASSISTANT_USAGE_TIME_ZONE,
  parseAssistantUsageDays,
  type AssistantUsageDay,
  type AssistantUsageHour,
  type AssistantUsageLearning,
  type AssistantUsageProduct,
  type AssistantUsageSummary,
  type UsagePricing,
  type UsageTokens,
} from "@/lib/assistant/usage-shared";
import { readAssistantUsageRecording } from "@/lib/assistant/usage-recording";
import { macauCalendarDate, macauStartOfDay } from "@/lib/time/macau";
import supabaseAdmin from "@/lib/supabase/admin";

export type {
  AssistantUsageDay,
  AssistantUsageHour,
  AssistantUsageLearning,
  AssistantUsageProduct,
  AssistantUsageSummary,
  AssistantUsageDayWindow,
  UsagePricing,
  UsageTokens,
} from "@/lib/assistant/usage-shared";
export { ASSISTANT_USAGE_DAY_WINDOWS, parseAssistantUsageDays } from "@/lib/assistant/usage-shared";

const TOKENS_PER_MTOK = 1_000_000;

const parsePrice = (raw: string | undefined): number | null => {
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
};

export function readUsagePricing(
  env: Record<string, string | undefined> = process.env,
): UsagePricing {
  return {
    inputPerMTok: parsePrice(env.AI_PRICE_INPUT_PER_MTOK),
    cachedInputPerMTok: parsePrice(env.AI_PRICE_CACHED_INPUT_PER_MTOK),
    outputPerMTok: parsePrice(env.AI_PRICE_OUTPUT_PER_MTOK),
  };
}

/**
 * Estimated, never billed: provider token counts times configured list prices.
 * Cached input is a subset of input tokens, so it is priced separately.
 */
export function estimateUsageCost(
  tokens: UsageTokens,
  pricing: UsagePricing,
): number | null {
  if (!pricing.inputPerMTok || !pricing.outputPerMTok) return null;
  if (tokens.inputTokens == null || tokens.outputTokens == null) return null;

  const cached = Math.min(tokens.cachedInputTokens ?? 0, tokens.inputTokens);
  const uncached = tokens.inputTokens - cached;
  const cachedPrice = pricing.cachedInputPerMTok ?? pricing.inputPerMTok;

  const inputCost = (uncached * pricing.inputPerMTok + cached * cachedPrice) / TOKENS_PER_MTOK;
  const outputCost = (tokens.outputTokens * pricing.outputPerMTok) / TOKENS_PER_MTOK;
  return Number((inputCost + outputCost).toFixed(6));
}

type DailyRow = {
  day: string;
  accepted: number | string;
  completed: number | string;
  provider_errors: number | string;
  client_aborted?: number | string;
  execution_limit?: number | string;
  denied: number | string;
  rejected: number | string;
  input_tokens: number | string | null;
  cached_input_tokens: number | string | null;
  output_tokens: number | string | null;
  model_ms?: number | string;
  steps?: number | string;
  tool_calls?: number | string;
};

type ProductRow = {
  unique_users: number | string;
  returning_users: number | string;
  threads_total: number | string;
  threads_multi_run: number | string;
  client_aborted: number | string;
  execution_limit: number | string;
  duration_p50_ms: number | string | null;
  duration_p95_ms: number | string | null;
  input_tokens: number | string | null;
  cached_input_tokens: number | string | null;
  provider_errors_24h: number | string;
};

type LearningRow = {
  first_text_p50_ms: number | string | null;
  first_text_p95_ms: number | string | null;
  first_activity_p50_ms: number | string | null;
  first_activity_p95_ms: number | string | null;
  completed_no_text: number | string;
  replay_runs: number | string;
  continuation_runs: number | string;
  tool_run_counts: Record<string, number> | null;
  outcome_totals: Record<string, number> | null;
};

type HourlyRow = {
  bucket: string;
  completed: number | string;
  provider_errors: number | string;
  denied: number | string;
  client_aborted: number | string;
};

const count = (value: number | string | null | undefined): number =>
  value == null ? 0 : Number(value);

const nullableInt = (value: number | string | null | undefined): number | null =>
  value == null ? null : Number(value);

const sumTokens = (
  rows: readonly DailyRow[],
  key: "input_tokens" | "output_tokens" | "cached_input_tokens",
): number | null => {
  let total: number | null = null;
  for (const row of rows) {
    const raw = row[key];
    if (raw == null) continue;
    total = (total ?? 0) + Number(raw);
  }
  return total;
};

const sumNumeric = (rows: readonly DailyRow[], key: keyof DailyRow): number =>
  rows.reduce((total, row) => total + count(row[key] as number | string | null | undefined), 0);

function cacheHitRate(input: number | null, cached: number | null): number | null {
  if (input == null || input <= 0 || cached == null) return null;
  return Number((cached / input).toFixed(4));
}

function toDay(row: DailyRow, pricing: UsagePricing, macauToday: string): AssistantUsageDay {
  const inputTokens = row.input_tokens == null ? null : Number(row.input_tokens);
  const cachedInputTokens =
    row.cached_input_tokens == null ? null : Number(row.cached_input_tokens);
  const outputTokens = row.output_tokens == null ? null : Number(row.output_tokens);
  return {
    day: row.day,
    isPartial: row.day === macauToday,
    accepted: count(row.accepted),
    completed: count(row.completed),
    providerErrors: count(row.provider_errors),
    clientAborted: count(row.client_aborted),
    executionLimit: count(row.execution_limit),
    denied: count(row.denied),
    rejected: count(row.rejected),
    inputTokens,
    cachedInputTokens,
    outputTokens,
    modelMs: count(row.model_ms),
    steps: count(row.steps),
    toolCalls: count(row.tool_calls),
    estimatedCostUsd: estimateUsageCost(
      { inputTokens, cachedInputTokens, outputTokens },
      pricing,
    ),
  };
}

function toProduct(row: ProductRow | null): AssistantUsageProduct {
  const input = row?.input_tokens == null ? null : Number(row.input_tokens);
  const cached = row?.cached_input_tokens == null ? null : Number(row.cached_input_tokens);
  return {
    uniqueUsers: count(row?.unique_users),
    returningUsers: count(row?.returning_users),
    threadsTotal: count(row?.threads_total),
    threadsMultiRun: count(row?.threads_multi_run),
    clientAborted: count(row?.client_aborted),
    executionLimit: count(row?.execution_limit),
    durationP50Ms: nullableInt(row?.duration_p50_ms),
    durationP95Ms: nullableInt(row?.duration_p95_ms),
    cacheHitRate: cacheHitRate(input, cached),
    providerErrors24h: count(row?.provider_errors_24h),
  };
}

function toHourly(row: HourlyRow): AssistantUsageHour {
  return {
    bucket: row.bucket,
    completed: count(row.completed),
    providerErrors: count(row.provider_errors),
    denied: count(row.denied),
    clientAborted: count(row.client_aborted),
  };
}

const USAGE_SCHEMA_MISSING_CODES = new Set(["PGRST202", "PGRST205", "42P01", "42703"]);

type UsageSummaryError = NonNullable<AssistantUsageSummary["error"]>;

function postgrestCode(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  const code = (error as { code: unknown }).code;
  return typeof code === "string" ? code : null;
}

function classifyUsageReadError(error: unknown): UsageSummaryError {
  const code = postgrestCode(error);
  if (code && USAGE_SCHEMA_MISSING_CODES.has(code)) return "usage_schema_missing";
  return "usage_unavailable";
}

function mergeUsageError(
  current: UsageSummaryError | undefined,
  next: UsageSummaryError,
): UsageSummaryError {
  if (next === "usage_schema_missing" || current === "usage_schema_missing") {
    return "usage_schema_missing";
  }
  return "usage_unavailable";
}

function recordUsageReadFailure(
  error: unknown,
  current: UsageSummaryError | undefined,
): UsageSummaryError {
  const code = postgrestCode(error);
  if (code) console.error("[assistant-usage]", code);
  return mergeUsageError(current, classifyUsageReadError(error));
}

async function headCount(
  table: "assistant_turn_charges" | "assistant_usage_events",
  options: { column: string; since: string; outcome?: string },
): Promise<number> {
  let query = supabaseAdmin
    .from(table)
    .select("*", { count: "exact", head: true })
    .gte(options.column, options.since);
  if (options.outcome) query = query.eq("outcome", options.outcome);

  const { count: rows, error } = await query;
  if (error) throw error;
  return rows ?? 0;
}

const emptyProduct = (): AssistantUsageProduct => toProduct(null);

function toLearning(row: LearningRow | null): AssistantUsageLearning {
  return {
    firstTextP50Ms: nullableInt(row?.first_text_p50_ms),
    firstTextP95Ms: nullableInt(row?.first_text_p95_ms),
    firstActivityP50Ms: nullableInt(row?.first_activity_p50_ms),
    firstActivityP95Ms: nullableInt(row?.first_activity_p95_ms),
    completedNoText: count(row?.completed_no_text),
    replayRuns: count(row?.replay_runs),
    continuationRuns: count(row?.continuation_runs),
    toolRunCounts: row?.tool_run_counts ?? {},
    outcomeTotals: row?.outcome_totals ?? {},
  };
}

const emptyLearning = (): AssistantUsageLearning => toLearning(null);

/** Aggregates only. No user hash, thread hash, prompt, or reply leaves this module. */
export async function readAssistantUsageSummary(
  now: Date = new Date(),
  options?: { days?: number },
): Promise<AssistantUsageSummary> {
  const dayWindow = parseAssistantUsageDays(options?.days);
  const pricing = readUsagePricing();
  const configured = Boolean(pricing.inputPerMTok && pricing.outputPerMTok);
  const macauToday = macauCalendarDate(now);

  const hourSince = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const daySince = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const macauTodayStart = macauStartOfDay(now).toISOString();

  let base: { perHour: number; perDay: number };
  try {
    const config = await resolveAssistantConfig();
    base = { perHour: config.ratePerHour, perDay: config.ratePerDay };
  } catch {
    const config = readAssistantConfig();
    base = { perHour: config.ratePerHour, perDay: config.ratePerDay };
  }

  let usageError: UsageSummaryError | undefined;
  let chargedTurnsHour = 0;
  let chargedTurnsDay = 0;
  let denialsToday = 0;
  try {
    [chargedTurnsHour, chargedTurnsDay, denialsToday] = await Promise.all([
      headCount("assistant_turn_charges", { column: "charged_at", since: hourSince }),
      headCount("assistant_turn_charges", { column: "charged_at", since: daySince }),
      headCount("assistant_usage_events", {
        column: "occurred_at",
        since: macauTodayStart,
        outcome: "denied_quota",
      }),
    ]);
  } catch (error) {
    usageError = recordUsageReadFailure(error, usageError);
  }

  let rows: DailyRow[] = [];
  let productRow: ProductRow | null = null;
  let learningRow: LearningRow | null = null;
  let hourlyRows: HourlyRow[] = [];

  const [dailyResult, productResult, learningResult, hourlyResult] = await Promise.all([
    supabaseAdmin.rpc("assistant_usage_daily", { target_days: dayWindow }),
    supabaseAdmin.rpc("assistant_usage_product_stats", { target_days: dayWindow }),
    supabaseAdmin.rpc("assistant_usage_learning_stats", { target_days: dayWindow }),
    supabaseAdmin.rpc("assistant_usage_hourly", { target_hours: 48 }),
  ]);

  if (dailyResult.error) {
    usageError = recordUsageReadFailure(dailyResult.error, usageError);
  } else {
    rows = Array.isArray(dailyResult.data) ? (dailyResult.data as DailyRow[]) : [];
  }

  if (productResult.error) {
    usageError = recordUsageReadFailure(productResult.error, usageError);
  } else if (Array.isArray(productResult.data) && productResult.data[0]) {
    productRow = productResult.data[0] as ProductRow;
  }

  if (learningResult.error) {
    usageError = recordUsageReadFailure(learningResult.error, usageError);
  } else if (Array.isArray(learningResult.data) && learningResult.data[0]) {
    learningRow = learningResult.data[0] as LearningRow;
  }

  if (hourlyResult.error) {
    usageError = recordUsageReadFailure(hourlyResult.error, usageError);
  } else {
    hourlyRows = Array.isArray(hourlyResult.data) ? (hourlyResult.data as HourlyRow[]) : [];
  }

  const daily = rows.map((row) => toDay(row, pricing, macauToday));
  const product = productRow ? toProduct(productRow) : emptyProduct();
  const learning = learningRow ? toLearning(learningRow) : emptyLearning();
  const hourly = hourlyRows.map(toHourly);

  return {
    generatedAt: now.toISOString(),
    timezone: ASSISTANT_USAGE_TIME_ZONE,
    recording: readAssistantUsageRecording(),
    limits: base,
    current: { chargedTurnsHour, chargedTurnsDay, denialsToday },
    totals: {
      unfinishedRuns: daily.reduce((total, day) => total + day.accepted, 0),
      completed: daily.reduce((total, day) => total + day.completed, 0),
      providerErrors: daily.reduce((total, day) => total + day.providerErrors, 0),
      clientAborted: daily.reduce((total, day) => total + day.clientAborted, 0),
      executionLimit: daily.reduce((total, day) => total + day.executionLimit, 0),
      denied: daily.reduce((total, day) => total + day.denied, 0),
      rejected: daily.reduce((total, day) => total + day.rejected, 0),
      inputTokens: sumTokens(rows, "input_tokens"),
      cachedInputTokens: sumTokens(rows, "cached_input_tokens"),
      outputTokens: sumTokens(rows, "output_tokens"),
      modelMs: sumNumeric(rows, "model_ms"),
    },
    product,
    learning,
    daily,
    hourly,
    cost: { estimate: true, configured, currency: "USD" },
    ...(usageError ? { error: usageError } : {}),
  };
}
