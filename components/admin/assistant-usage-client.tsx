"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  ASSISTANT_USAGE_DAY_WINDOWS,
  ASSISTANT_USAGE_TIME_ZONE,
  type AssistantUsageDayWindow,
  type AssistantUsageSummary,
} from "@/lib/assistant/usage-shared";
import { macauStartOfDay } from "@/lib/time/macau";
import { cn } from "@/lib/utils";

const AssistantUsageCharts = dynamic(() => import("@/components/admin/assistant-usage-charts"), {
  ssr: false,
});

const number = (value: number | null): string =>
  value == null ? "—" : value.toLocaleString("en-US");

const percent = (value: number | null): string =>
  value == null ? "—" : `${(value * 100).toFixed(1)}%`;

const durationMs = (value: number | null): string =>
  value == null ? "—" : `${(value / 1000).toFixed(1)} s`;

function formatGeneratedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: ASSISTANT_USAGE_TIME_ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-background px-2.5 py-1.5">
      <div className="text-[11px] leading-4 text-muted-foreground">{label}</div>
      <div className="text-base font-semibold tabular-nums leading-6">{value}</div>
    </div>
  );
}

function Metric({
  label,
  value,
  title,
}: {
  label: string;
  value: string;
  title?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5" title={title}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-md border px-2.5 py-2">
      <h3 className="text-xs font-medium text-foreground">{title}</h3>
      <dl className="mt-1">{children}</dl>
    </section>
  );
}

function msUntilNextMacauMidnight(now = new Date()): number {
  const today = macauStartOfDay(now);
  const next = new Date(today.getTime() + 24 * 60 * 60 * 1000);
  return Math.max(1_000, next.getTime() - now.getTime() + 1_000);
}

export default function AssistantUsageClient({ initial }: { initial: AssistantUsageSummary }) {
  const [summary, setSummary] = useState(initial);
  const [days, setDays] = useState<AssistantUsageDayWindow>(14);
  const [refreshing, setRefreshing] = useState(false);

  const loadSummary = useCallback(async (windowDays: AssistantUsageDayWindow) => {
    setRefreshing(true);
    try {
      const response = await fetch(`/api/admin/assistant/usage?days=${windowDays}`, { cache: "no-store" });
      if (!response.ok) {
        toast.error("Failed to refresh usage");
        return;
      }
      setSummary((await response.json()) as AssistantUsageSummary);
    } catch {
      toast.error("Failed to refresh usage");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible") void loadSummary(days);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [days, loadSummary]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        void loadSummary(days);
        schedule();
      }, msUntilNextMacauMidnight());
    };
    schedule();
    return () => clearTimeout(timer);
  }, [days, loadSummary]);

  async function changeWindow(next: AssistantUsageDayWindow) {
    if (next === days || refreshing) return;
    setDays(next);
    await loadSummary(next);
  }

  const multiThreadShare =
    summary.product.threadsTotal > 0
      ? summary.product.threadsMultiRun / summary.product.threadsTotal
      : null;

  return (
    <div className="rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-medium">Usage</div>
          <p className="text-[11px] text-muted-foreground">
            Updated {formatGeneratedAt(summary.generatedAt)} · {ASSISTANT_USAGE_TIME_ZONE}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Usage date range"
            className="inline-flex rounded-md border p-0.5"
          >
            {ASSISTANT_USAGE_DAY_WINDOWS.map((window) => (
              <button
                key={window}
                type="button"
                disabled={refreshing}
                aria-pressed={days === window}
                onClick={() => void changeWindow(window)}
                className={cn(
                  "min-h-8 rounded px-2 py-1 text-xs font-medium transition-colors disabled:opacity-50",
                  days === window ? "bg-brand text-brand-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {window}d
              </button>
            ))}
          </div>
          <Button size="sm" variant="outline" className="h-8 px-2 text-xs" onClick={() => void loadSummary(days)} disabled={refreshing}>
            {refreshing ? "Refreshing…" : "Refresh"}
          </Button>
        </div>
      </div>

      {summary.recording.status === "preview_readonly" ? (
        <p role="status" className="mt-2 rounded-md border border-warning/40 bg-warning/10 px-2 py-1.5 text-xs">
          Preview worker: showing production usage, read-only. Turns on this preview are not recorded.
        </p>
      ) : null}
      {summary.recording.status === "dev_quota_bypass" ? (
        <p role="status" className="mt-2 rounded-md border border-warning/40 bg-warning/10 px-2 py-1.5 text-xs">
          DISABLE_RATE_LIMIT is on. Quota is not enforced; usage is still written after each run.
        </p>
      ) : null}
      {summary.error === "usage_schema_missing" ? (
        <p role="status" className="mt-2 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-xs">
          Usage tables are not installed on this database. Apply the assistant admin ops migrations.
        </p>
      ) : null}
      {summary.error === "usage_unavailable" ? (
        <p role="status" className="mt-2 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-xs">
          Usage is temporarily unavailable. Quota enforcement is unaffected.
        </p>
      ) : null}

      <div className="mt-2 grid grid-cols-2 gap-px overflow-hidden rounded-md border bg-border sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Unique users" value={number(summary.product.uniqueUsers)} />
        <Kpi label="Completed runs" value={number(summary.totals.completed)} />
        <Kpi label="Charged turns · last 24h" value={number(summary.current.chargedTurnsDay)} />
        <Kpi label="Provider failures · 24h" value={number(summary.product.providerErrors24h)} />
        <Kpi label="Duration p95" value={durationMs(summary.product.durationP95Ms)} />
        <Kpi label="Cache hit rate" value={percent(summary.product.cacheHitRate)} />
      </div>

      <div className="mt-2 grid gap-2 md:grid-cols-3">
        <Panel title="Health">
          <Metric label="Charged turns · last hour" value={number(summary.current.chargedTurnsHour)} />
          <Metric
            label="Quota denials"
            value={`${number(summary.current.denialsToday)} today · ${number(summary.totals.denied)} / ${days}d`}
            title="Today is the Macau calendar day. The second figure is the selected window."
          />
          <Metric
            label="Unfinished runs"
            value={number(summary.totals.unfinishedRuns)}
            title="Accepted runs that never recorded a final outcome."
          />
          <Metric
            label="Per-user limit"
            value={`${summary.limits.perHour}/hr · ${summary.limits.perDay}/day`}
          />
        </Panel>
        <Panel title="Adoption">
          <Metric label="Returning users" value={number(summary.product.returningUsers)} />
          <Metric
            label="Multi-turn threads"
            value={percent(multiThreadShare)}
            title={`${summary.product.threadsMultiRun} of ${summary.product.threadsTotal} threads had more than one run.`}
          />
          <Metric label="Stopped (inferred)" value={number(summary.product.clientAborted)} />
          <Metric label="Step limit hits" value={number(summary.product.executionLimit)} />
        </Panel>
        <Panel title="Performance">
          <Metric label="Duration p50" value={durationMs(summary.product.durationP50Ms)} />
          <Metric
            label="First answer p50"
            value={durationMs(summary.learning.firstTextP50Ms)}
            title="Time to the first answer text in a completed run."
          />
          <Metric
            label="Provider failures"
            value={`${number(summary.totals.providerErrors)} / ${days}d`}
          />
          <Metric label="Rejected" value={number(summary.totals.rejected)} />
          <Metric
            label="Tokens in / out"
            value={`${number(summary.totals.inputTokens)} / ${number(summary.totals.outputTokens)}`}
          />
        </Panel>
      </div>

      <div className="mt-2 rounded-md border px-2.5 py-2">
        <h3 className="text-xs font-medium text-foreground">Product signals</h3>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          Measured from completed runs in the selected window. Stops and return visits stay under Adoption
          and are inferred, not satisfaction.
        </p>
        <dl className="mt-2 grid gap-2 md:grid-cols-2">
          <div>
            <Metric
              label="First answer p95"
              value={durationMs(summary.learning.firstTextP95Ms)}
              title="End-to-end duration p95 stays in the KPI row above."
            />
            <Metric
              label="First activity p50"
              value={durationMs(summary.learning.firstActivityP50Ms)}
              title="First tool trace or answer text from run start."
            />
            <Metric
              label="Completed without answer text"
              value={number(summary.learning.completedNoText)}
            />
            <Metric
              label="Same-turn replays"
              value={number(summary.learning.replayRuns)}
              title="Uncharged reruns on the same turn (inferred friction)."
            />
            <Metric label="Tool continuations" value={number(summary.learning.continuationRuns)} />
          </div>
          <div>
            <div className="text-[11px] font-medium text-muted-foreground">Tool usage (runs)</div>
            <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto text-xs">
              {Object.entries(summary.learning.toolRunCounts)
                .sort((left, right) => right[1] - left[1])
                .slice(0, 12)
                .map(([tool, runs]) => (
                  <li key={tool} className="flex justify-between gap-2 tabular-nums">
                    <span className="truncate font-mono text-[11px]">{tool}</span>
                    <span>{runs.toLocaleString("en-US")}</span>
                  </li>
                ))}
              {Object.keys(summary.learning.toolRunCounts).length === 0 ? (
                <li className="text-muted-foreground">No tool names recorded yet.</li>
              ) : null}
            </ul>
            <div className="mt-2 text-[11px] font-medium text-muted-foreground">Tool outcomes</div>
            <ul className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
              {Object.entries(summary.learning.outcomeTotals)
                .sort((left, right) => right[1] - left[1])
                .map(([outcome, total]) => (
                  <li
                    key={outcome}
                    className="rounded border border-border bg-background px-1.5 py-0.5 tabular-nums"
                  >
                    {outcome}: {total.toLocaleString("en-US")}
                  </li>
                ))}
              {Object.keys(summary.learning.outcomeTotals).length === 0 ? (
                <li className="text-muted-foreground">No outcome classes yet.</li>
              ) : null}
            </ul>
          </div>
        </dl>
      </div>

      <AssistantUsageCharts
        daily={summary.daily}
        hourly={summary.hourly}
        costConfigured={summary.cost.configured}
      />
    </div>
  );
}
