export type UsageTokens = {
  inputTokens: number | null;
  cachedInputTokens?: number | null;
  outputTokens: number | null;
};

export type UsagePricing = {
  inputPerMTok: number | null;
  cachedInputPerMTok: number | null;
  outputPerMTok: number | null;
};

export const ASSISTANT_USAGE_TIME_ZONE = "Asia/Macau";

export type AssistantUsageDay = {
  day: string;
  isPartial: boolean;
  accepted: number;
  completed: number;
  providerErrors: number;
  clientAborted: number;
  executionLimit: number;
  denied: number;
  rejected: number;
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
  modelMs: number;
  steps: number;
  toolCalls: number;
  estimatedCostUsd: number | null;
};

export type AssistantUsageHour = {
  bucket: string;
  completed: number;
  providerErrors: number;
  denied: number;
  clientAborted: number;
};

export type AssistantUsageProduct = {
  uniqueUsers: number;
  returningUsers: number;
  threadsTotal: number;
  threadsMultiRun: number;
  clientAborted: number;
  executionLimit: number;
  durationP50Ms: number | null;
  durationP95Ms: number | null;
  cacheHitRate: number | null;
  providerErrors24h: number;
};

export type AssistantUsageLearning = {
  firstTextP50Ms: number | null;
  firstTextP95Ms: number | null;
  firstActivityP50Ms: number | null;
  firstActivityP95Ms: number | null;
  completedNoText: number;
  replayRuns: number;
  continuationRuns: number;
  toolRunCounts: Record<string, number>;
  outcomeTotals: Record<string, number>;
};

export type AssistantUsageRecording =
  | { status: "live" }
  | { status: "preview_readonly" }
  | { status: "dev_quota_bypass" };

export type AssistantUsageSummary = {
  generatedAt: string;
  timezone: typeof ASSISTANT_USAGE_TIME_ZONE;
  recording: AssistantUsageRecording;
  limits: { perHour: number; perDay: number };
  current: { chargedTurnsHour: number; chargedTurnsDay: number; denialsToday: number };
  totals: {
    unfinishedRuns: number;
    completed: number;
    providerErrors: number;
    clientAborted: number;
    executionLimit: number;
    denied: number;
    rejected: number;
    inputTokens: number | null;
    cachedInputTokens: number | null;
    outputTokens: number | null;
    modelMs: number;
  };
  product: AssistantUsageProduct;
  learning: AssistantUsageLearning;
  daily: AssistantUsageDay[];
  hourly: AssistantUsageHour[];
  cost: { estimate: true; configured: boolean; currency: "USD" };
  error?: "usage_unavailable" | "usage_schema_missing";
};

export const ASSISTANT_USAGE_DAY_WINDOWS = [7, 14, 30] as const;
export type AssistantUsageDayWindow = (typeof ASSISTANT_USAGE_DAY_WINDOWS)[number];

const DEFAULT_USAGE_DAYS: AssistantUsageDayWindow = 14;

export function parseAssistantUsageDays(
  value: number | string | null | undefined,
): AssistantUsageDayWindow {
  const parsed = typeof value === "string" ? Number(value) : value;
  if (parsed === 7 || parsed === 14 || parsed === 30) return parsed;
  return DEFAULT_USAGE_DAYS;
}
