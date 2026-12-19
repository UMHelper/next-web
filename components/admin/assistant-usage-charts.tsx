"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import { Bar, Line } from "react-chartjs-2";

import {
  ASSISTANT_USAGE_TIME_ZONE,
  type AssistantUsageDay,
  type AssistantUsageHour,
} from "@/lib/assistant/usage-shared";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, Tooltip, Legend);

function cssColor(variable: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  return value ? `hsl(${value})` : fallback;
}

function chartPalette() {
  return {
    brand: cssColor("--brand", "hsl(221 83% 53%)"),
    success: cssColor("--success", "hsl(142 76% 36%)"),
    destructive: cssColor("--destructive-strong", "hsl(0 72% 41%)"),
    muted: cssColor("--muted-foreground", "hsl(220 9% 46%)"),
    warning: cssColor("--warning", "hsl(26 90% 37%)"),
    border: cssColor("--border", "hsl(214 32% 91%)"),
    foreground: cssColor("--foreground", "hsl(221 39% 11%)"),
  };
}

function formatDayLabel(day: AssistantUsageDay): string {
  const base = day.day.slice(5);
  return day.isPartial ? `${base}*` : base;
}

function formatHourLabel(bucket: string): string {
  const date = new Date(bucket);
  if (Number.isNaN(date.getTime())) return bucket;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: ASSISTANT_USAGE_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function dailyTickLabel(this: { getLabelForValue: (value: number) => string }, value: string | number, index: number, ticks: unknown[]) {
  const last = ticks.length - 1;
  const step = Math.max(1, Math.ceil(ticks.length / 7));
  if (index === 0 || index === last || index % step === 0) {
    return this.getLabelForValue(Number(value));
  }
  return "";
}

const baseChartOptions = (colors: ReturnType<typeof chartPalette>) => ({
  responsive: true,
  maintainAspectRatio: false,
  interaction: { mode: "index" as const, intersect: false },
  plugins: {
    legend: {
      labels: {
        color: colors.foreground,
        boxWidth: 8,
        boxHeight: 8,
        font: { size: 10 },
        padding: 8,
      },
    },
  },
  scales: {
    x: {
      ticks: {
        color: colors.muted,
        maxRotation: 0,
        autoSkip: false,
        font: { size: 10 },
        callback: dailyTickLabel,
      },
      grid: { color: colors.border },
    },
  },
});

export default function AssistantUsageCharts({
  daily,
  hourly,
  costConfigured,
}: {
  daily: AssistantUsageDay[];
  hourly: AssistantUsageHour[];
  costConfigured: boolean;
}) {
  const [colors, setColors] = useState(chartPalette);

  useEffect(() => {
    const update = () => setColors(chartPalette());
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  const dailyLabels = useMemo(() => daily.map((row) => formatDayLabel(row)), [daily]);
  const hourlyLabels = useMemo(() => hourly.map((row) => formatHourLabel(row.bucket)), [hourly]);

  const activityData = useMemo(
    () => ({
      labels: dailyLabels,
      datasets: [
        {
          label: "Unfinished runs",
          data: daily.map((row) => row.accepted),
          borderColor: colors.brand,
          backgroundColor: colors.brand,
          tension: 0.2,
          pointRadius: 1.5,
        },
        {
          label: "Completed",
          data: daily.map((row) => row.completed),
          borderColor: colors.success,
          backgroundColor: colors.success,
          tension: 0.2,
          pointRadius: 1.5,
        },
        {
          label: "Provider errors",
          data: daily.map((row) => row.providerErrors),
          borderColor: colors.destructive,
          backgroundColor: colors.destructive,
          tension: 0.2,
          pointRadius: 1.5,
        },
        {
          label: "Stopped",
          data: daily.map((row) => row.clientAborted),
          borderColor: colors.muted,
          backgroundColor: colors.muted,
          tension: 0.2,
          pointRadius: 1.5,
        },
        {
          label: "Denied",
          data: daily.map((row) => row.denied),
          borderColor: colors.warning,
          backgroundColor: colors.warning,
          tension: 0.2,
          pointRadius: 1.5,
        },
        {
          label: "Rejected",
          data: daily.map((row) => row.rejected),
          borderColor: colors.border,
          backgroundColor: colors.border,
          tension: 0.2,
          pointRadius: 1.5,
        },
      ],
    }),
    [colors, daily, dailyLabels],
  );

  const tokenDatasets = useMemo(() => {
    const datasets: Array<{
      label: string;
      data: number[];
      borderColor: string;
      backgroundColor: string;
      tension: number;
      pointRadius: number;
      yAxisID: "y" | "y1";
    }> = [
      {
        label: "Input tokens",
        data: daily.map((row) => row.inputTokens ?? 0),
        borderColor: colors.brand,
        backgroundColor: colors.brand,
        tension: 0.2,
        pointRadius: 1.5,
        yAxisID: "y",
      },
      {
        label: "Cached input tokens",
        data: daily.map((row) => row.cachedInputTokens ?? 0),
        borderColor: colors.muted,
        backgroundColor: colors.muted,
        tension: 0.2,
        pointRadius: 1.5,
        yAxisID: "y",
      },
      {
        label: "Output tokens",
        data: daily.map((row) => row.outputTokens ?? 0),
        borderColor: colors.success,
        backgroundColor: colors.success,
        tension: 0.2,
        pointRadius: 1.5,
        yAxisID: "y",
      },
    ];
    if (costConfigured) {
      datasets.push({
        label: "Est. cost (USD)",
        data: daily.map((row) => row.estimatedCostUsd ?? 0),
        borderColor: colors.warning,
        backgroundColor: colors.warning,
        tension: 0.2,
        pointRadius: 1.5,
        yAxisID: "y1",
      });
    }
    return datasets;
  }, [colors, costConfigured, daily]);

  const hourlyData = useMemo(
    () => ({
      labels: hourlyLabels,
      datasets: [
        {
          label: "Completed",
          data: hourly.map((row) => row.completed),
          backgroundColor: colors.success,
          borderColor: colors.success,
          borderWidth: 0,
        },
        {
          label: "Provider errors",
          data: hourly.map((row) => row.providerErrors),
          backgroundColor: colors.destructive,
          borderColor: colors.destructive,
          borderWidth: 0,
        },
      ],
    }),
    [colors, hourly, hourlyLabels],
  );

  const activityOptions = useMemo(
    () => ({
      ...baseChartOptions(colors),
      scales: {
        ...baseChartOptions(colors).scales,
        y: {
          beginAtZero: true,
          ticks: { color: colors.muted, precision: 0, font: { size: 10 } },
          grid: { color: colors.border },
        },
      },
    }),
    [colors],
  );

  const tokenOptions = useMemo(
    () => ({
      ...baseChartOptions(colors),
      scales: {
        ...baseChartOptions(colors).scales,
        y: {
          position: "left" as const,
          beginAtZero: true,
          ticks: { color: colors.muted, precision: 0, font: { size: 10 } },
          grid: { color: colors.border },
        },
        ...(costConfigured
          ? {
              y1: {
                position: "right" as const,
                beginAtZero: true,
                ticks: {
                  color: colors.muted,
                  font: { size: 10 },
                  callback: (value: string | number) => `$${Number(value).toFixed(4)}`,
                },
                grid: { drawOnChartArea: false },
              },
            }
          : {}),
      },
    }),
    [colors, costConfigured],
  );

  const hourlyOptions = useMemo(
    () => ({
      ...baseChartOptions(colors),
      scales: {
        ...baseChartOptions(colors).scales,
        x: {
          stacked: true,
          ticks: {
            color: colors.muted,
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 12,
            font: { size: 10 },
            callback(this: { getLabelForValue: (value: number) => string }, value: string | number) {
              return this.getLabelForValue(Number(value));
            },
          },
          grid: { color: colors.border },
        },
        y: {
          beginAtZero: true,
          stacked: true,
          ticks: { color: colors.muted, precision: 0, font: { size: 10 } },
          grid: { color: colors.border },
        },
      },
    }),
    [colors],
  );

  return (
    <div className="mt-2 space-y-2">
      <div className="grid gap-2 lg:grid-cols-2">
        <div>
          <div className="mb-1 text-[11px] font-medium text-muted-foreground">Daily outcomes</div>
          <div className="h-40">
            <Line aria-label="Daily turn outcomes" data={activityData} options={activityOptions} />
          </div>
        </div>
        <div>
          <div className="mb-1 text-[11px] font-medium text-muted-foreground">Daily tokens</div>
          <div className="h-40">
            <Line
              aria-label="Daily tokens and cost"
              data={{ labels: dailyLabels, datasets: tokenDatasets }}
              options={tokenOptions}
            />
          </div>
        </div>
      </div>
      <div>
        <div className="mb-1 text-[11px] font-medium text-muted-foreground">Hourly volume · last 48h</div>
        <div className="h-32">
          <Bar aria-label="Hourly completed runs" data={hourlyData} options={hourlyOptions} />
        </div>
      </div>
    </div>
  );
}
