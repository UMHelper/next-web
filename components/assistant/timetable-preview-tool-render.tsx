"use client";

import Link from "next/link";
import { useRenderTool } from "@copilotkit/react-core/v2";
import { useCallback, useMemo, useRef, useState } from "react";
import { z } from "zod/v4";

import { ToolFailureAlert } from "@/components/assistant/tool-failure-alert";
import { Bilingual, BilingualInline, type Copy } from "@/components/bilingual";
import WeekGrid from "@/components/timetable/week-grid";
import ProposalCard from "@/components/timetable/proposal-card";
import {
  PREVIEW_TIMETABLE_TOOL_NAME,
  parseTimetablePreviewResult,
  type PreviewSection,
  type TimetablePreviewResult,
} from "@/lib/assistant/timetable-preview";
import {
  analyzeTimetable,
  type AnalyzedConflict,
  type AnalyzedMeeting,
  type DayGap,
} from "@/lib/timetable/analysis";
import type { PlanSection, Weekday } from "@/lib/timetable/schema";
import { buildReviewPath } from "@/lib/site";

const DAY_NAMES: Record<Weekday, string> = {
  MON: "Monday",
  TUE: "Tuesday",
  WED: "Wednesday",
  THU: "Thursday",
  FRI: "Friday",
  SAT: "Saturday",
  SUN: "Sunday",
};

const TAB_LABELS: Record<Weekday, string> = {
  MON: "Mon",
  TUE: "Tue",
  WED: "Wed",
  THU: "Thu",
  FRI: "Fri",
  SAT: "Sat",
  SUN: "Sun",
};

const DAY_ZH: Record<Weekday, string> = {
  MON: "星期一",
  TUE: "星期二",
  WED: "星期三",
  THU: "星期四",
  FRI: "星期五",
  SAT: "星期六",
  SUN: "星期日",
};

const TAB_ZH: Record<Weekday, string> = {
  MON: "一",
  TUE: "二",
  WED: "三",
  THU: "四",
  FRI: "五",
  SAT: "六",
  SUN: "日",
};

const PREVIEW_FAILURE: Copy = {
  en: "Couldn't build the timetable preview.",
  zh: "無法產生課表預覽。",
};
const READ_FAILURE: Copy = { en: "Couldn't read your timetable.", zh: "無法讀取你的課表。" };

function formatTimeRange(start: string, end: string) {
  return `${start}–${end}`;
}

function formatHyphenRange(range: string) {
  const [start, end] = range.split("-");
  return formatTimeRange(start, end);
}

function formatGapDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours === 0) return `${remainder}m`;
  if (remainder === 0) return `${hours}h`;
  return `${hours}h ${remainder}m`;
}

function stripPreviewSection(section: PreviewSection): PlanSection {
  const { origin: _origin, replaces: _replaces, ...plan } = section;
  return plan;
}

function overlapLines(meeting: AnalyzedMeeting, conflicts: AnalyzedConflict[]) {
  return conflicts
    .filter(
      (conflict) =>
        conflict.day === meeting.day &&
        (conflict.a === meeting.label || conflict.b === meeting.label),
    )
    .map((conflict) => {
      const other = conflict.a === meeting.label ? conflict.b : conflict.a;
      return {
        en: `Overlaps ${other} ${formatHyphenRange(conflict.overlap)}`,
        zh: `與 ${other} 在 ${formatHyphenRange(conflict.overlap)} 重疊`,
      };
    });
}

function dayTabName(day: Weekday, classCount: number, hasConflict: boolean) {
  const noun = classCount === 1 ? "class" : "classes";
  const base = `${DAY_NAMES[day]}, ${classCount} ${noun}`;
  const en = hasConflict ? `${base}, has a conflict` : base;
  const zh = hasConflict
    ? `${DAY_ZH[day]}，${classCount} 堂課，有衝堂`
    : `${DAY_ZH[day]}，${classCount} 堂課`;
  return `${en} ${zh}`;
}

function PreviewLoading() {
  return (
    <div className="text-xs text-muted-foreground" role="status">
      <Bilingual copy={{ en: "Building timetable preview…", zh: "正在產生課表預覽…" }} />
    </div>
  );
}

function DayTabs({
  days,
  conflicts,
  selected,
  onSelect,
}: {
  days: ReturnType<typeof analyzeTimetable>["days"];
  conflicts: AnalyzedConflict[];
  selected: Weekday;
  onSelect: (day: Weekday) => void;
}) {
  const tabRefs = useRef<Partial<Record<Weekday, HTMLButtonElement | null>>>({});

  const conflictDays = useMemo(() => new Set(conflicts.map((c) => c.day)), [conflicts]);
  const order = days.map((entry) => entry.day);

  const focusTab = useCallback((day: Weekday) => {
    tabRefs.current[day]?.focus();
  }, []);

  const onKeyDown = (event: React.KeyboardEvent, day: Weekday) => {
    const index = order.indexOf(day);
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const next = order[(index + 1) % order.length];
      onSelect(next);
      focusTab(next);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const next = order[(index + order.length - 1) % order.length];
      onSelect(next);
      focusTab(next);
    } else if (event.key === "Home") {
      event.preventDefault();
      onSelect(order[0]);
      focusTab(order[0]);
    } else if (event.key === "End") {
      event.preventDefault();
      onSelect(order[order.length - 1]);
      focusTab(order[order.length - 1]);
    }
  };

  return (
    <div role="tablist" aria-label="Day 星期" className="flex min-w-0 flex-wrap gap-1">
      {order.map((day) => {
        const summary = days.find((entry) => entry.day === day);
        const classCount = summary?.meetings.length ?? 0;
        const isSelected = selected === day;
        return (
          <button
            key={day}
            type="button"
            role="tab"
            ref={(node) => {
              tabRefs.current[day] = node;
            }}
            id={`preview-tab-${day}`}
            aria-controls={`preview-panel-${day}`}
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            aria-label={dayTabName(day, classCount, conflictDays.has(day))}
            onClick={() => onSelect(day)}
            onKeyDown={(event) => onKeyDown(event, day)}
            className="rounded border border-border px-2 py-1 text-xs data-[selected=true]:border-brand data-[selected=true]:bg-surface-subtle"
            data-selected={isSelected ? "true" : "false"}
          >
            {TAB_LABELS[day]} <span lang="zh-Hant">{TAB_ZH[day]}</span>
          </button>
        );
      })}
    </div>
  );
}

function DayAgenda({
  day,
  meetings,
  gaps,
  conflicts,
  previewByKey,
}: {
  day: Weekday;
  meetings: AnalyzedMeeting[];
  gaps: DayGap[];
  conflicts: AnalyzedConflict[];
  previewByKey: Map<string, PreviewSection>;
}) {
  if (meetings.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        <Bilingual copy={{ en: "No classes", zh: "沒有課" }} />
      </p>
    );
  }

  type Row =
    | { kind: "class"; meeting: AnalyzedMeeting; sortKey: string }
    | { kind: "gap"; gap: DayGap; sortKey: string };

  const rows: Row[] = [
    ...meetings.map((meeting) => ({
      kind: "class" as const,
      meeting,
      sortKey: meeting.start,
    })),
    ...gaps.map((gap) => ({
      kind: "gap" as const,
      gap,
      sortKey: gap.start,
    })),
  ].sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  return (
    <ol aria-label={`${DAY_NAMES[day]} classes ${DAY_ZH[day]}的課`} className="space-y-2 text-sm">
      {rows.map((row) => {
        if (row.kind === "gap") {
          return (
            <li key={`gap-${row.gap.start}`} className="text-muted-foreground">
              <Bilingual
                copy={{
                  en: `Free ${formatTimeRange(row.gap.start, row.gap.end)} · ${formatGapDuration(row.gap.minutes)}`,
                  zh: `空堂 ${formatTimeRange(row.gap.start, row.gap.end)} · ${formatGapDuration(row.gap.minutes)}`,
                }}
              />
            </li>
          );
        }
        const meeting = row.meeting;
        const preview = previewByKey.get(meeting.sectionKey);
        const overlaps = overlapLines(meeting, conflicts);
        return (
          <li key={`${meeting.sectionKey}-${meeting.start}`} className="space-y-0.5">
            <div className="font-medium">{formatTimeRange(meeting.start, meeting.end)}</div>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <Link
                href={buildReviewPath(meeting.courseCode, meeting.prof)}
                className="font-medium underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {meeting.label}
              </Link>
              {meeting.courseTitle ? (
                <span className="text-muted-foreground">{meeting.courseTitle}</span>
              ) : null}
            </div>
            {meeting.location ? (
              <div className="text-xs text-muted-foreground">{meeting.location}</div>
            ) : null}
            {preview?.origin === "added" ? (
              <div className="text-xs text-muted-foreground">
                <Bilingual copy={{ en: "Added in preview", zh: "預覽中新增" }} />
              </div>
            ) : null}
            {preview?.replaces ? (
              <div className="text-xs text-muted-foreground">
                <Bilingual copy={{ en: `Replaces ${preview.replaces}`, zh: `取代 ${preview.replaces}` }} />
              </div>
            ) : null}
            {overlaps.map((line) => (
              <div key={line.en} className="text-xs text-destructive-strong">
                <Bilingual copy={line} />
              </div>
            ))}
          </li>
        );
      })}
    </ol>
  );
}

function ReadyPreview({ data }: { data: Extract<TimetablePreviewResult, { status: "ready" }> }) {
  const planSections = useMemo(() => data.sections.map(stripPreviewSection), [data.sections]);
  const analysis = useMemo(
    () => analyzeTimetable(planSections, { partial: data.partial }),
    [planSections, data.partial],
  );
  const [selectedDay, setSelectedDay] = useState<Weekday>(data.focusDay);

  const previewByKey = useMemo(
    () => new Map(data.sections.map((section) => [section.key, section])),
    [data.sections],
  );

  const emphasizeKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const section of data.sections) {
      if (section.origin === "added") keys.add(section.key);
    }
    return keys;
  }, [data.sections]);

  const regionLabel = data.kind === "saved" ? "Saved timetable preview" : "Proposed timetable change";
  const heading: Copy =
    data.kind === "saved"
      ? { en: "Saved timetable", zh: "已儲存的課表" }
      : { en: "Proposed change", zh: "建議的變更" };
  const subline = data.plan !== null ? `${data.plan.name} · ${data.term}` : data.term;
  const courseNoun = analysis.courseCount === 1 ? "course" : "courses";
  const summary: Copy = {
    en: [
      `${analysis.courseCount} ${courseNoun} · ${analysis.conflicts.length} conflicts`,
      analysis.unscheduled.length > 0 ? `${analysis.unscheduled.length} without class times` : null,
    ]
      .filter(Boolean)
      .join(" · "),
    zh: [
      `${analysis.courseCount} 科 · ${analysis.conflicts.length} 個衝堂`,
      analysis.unscheduled.length > 0 ? `${analysis.unscheduled.length} 科沒有上課時間` : null,
    ]
      .filter(Boolean)
      .join(" · "),
  };

  return (
    <section aria-label={regionLabel} className="min-w-0 space-y-3 rounded-lg border p-3">
      <div className="space-y-1">
        <h3 className="text-base font-semibold leading-snug">
          {heading.en}{" "}
          <span lang="zh-Hant" className="mt-0.5 block text-sm font-medium text-muted-foreground">
            {heading.zh}
          </span>
        </h3>
        <p className="text-xs text-muted-foreground">{subline}</p>
        <p className="text-xs text-muted-foreground">
          <Bilingual copy={summary} />
        </p>
      </div>

      <div className="min-w-0 overflow-hidden">
        <WeekGrid sections={planSections} mini emphasizeKeys={emphasizeKeys} />
      </div>

      <DayTabs
        days={analysis.days}
        conflicts={analysis.conflicts}
        selected={selectedDay}
        onSelect={setSelectedDay}
      />

      <div
        role="tabpanel"
        id={`preview-panel-${selectedDay}`}
        aria-labelledby={`preview-tab-${selectedDay}`}
        className="min-w-0"
      >
        <DayAgenda
          day={selectedDay}
          meetings={analysis.days.find((entry) => entry.day === selectedDay)?.meetings ?? []}
          gaps={analysis.days.find((entry) => entry.day === selectedDay)?.gaps ?? []}
          conflicts={analysis.conflicts}
          previewByKey={previewByKey}
        />
      </div>

      {analysis.unscheduled.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          <Bilingual
            copy={{
              en: `No class times listed: ${analysis.unscheduled.join(", ")}`,
              zh: `沒有列出上課時間：${analysis.unscheduled.join(", ")}`,
            }}
          />
        </p>
      ) : null}

      {analysis.partial.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          <Bilingual
            copy={{
              en: `Some class times can't be shown: ${analysis.partial.join(", ")}`,
              zh: `部分上課時間無法顯示：${analysis.partial.join(", ")}`,
            }}
          />
        </p>
      ) : null}

      <footer className="space-y-1 border-t border-border pt-2 text-xs text-muted-foreground">
        {data.kind === "saved" ? (
          <Link
            href="/timetable"
            className="font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BilingualInline copy={{ en: "Open My Timetable", zh: "打開我的課表" }} />
          </Link>
        ) : data.proposal ? (
          <ProposalCard proposal={data.proposal} variant="actions" />
        ) : (
          <p>
            <Bilingual
              copy={{
                en: "Not saved. Add sections yourself from the course page or My Timetable.",
                zh: "尚未儲存。請從課程頁或我的課表自行加入班別。",
              }}
            />
          </p>
        )}
        <p>
          <Bilingual
            copy={{
              en: "Weekly pattern; holidays and cancellations are not shown.",
              zh: "這是每週固定時間，不包括假期和停課。",
            }}
          />
        </p>
      </footer>
    </section>
  );
}

function PreviewBody({ data }: { data: TimetablePreviewResult }) {
  if (data.status === "ready") {
    if (data.proposal?.kind === "import") {
      return <ProposalCard proposal={data.proposal} title="Import from SI WEB" />;
    }
    return <ReadyPreview data={data} />;
  }

  if (data.status === "no_pasted_timetable") {
    return (
      <p className="min-w-0 rounded-lg border p-3 text-sm text-muted-foreground">
        <Bilingual
          copy={{
            en: "Paste your SI WEB timetable into the chat first.",
            zh: "請先把 SI WEB 課表貼到對話裡。",
          }}
        />
      </p>
    );
  }

  if (data.status === "nothing_to_import") {
    return (
      <div className="min-w-0 space-y-1 rounded-lg border p-3 text-sm">
        <p>
          <Bilingual
            copy={{
              en: "None of the pasted sections are offered this term.",
              zh: "貼上的班別本學期都沒有開課。",
            }}
          />
        </p>
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {data.unresolved.map((item) => (
            <li key={`${item.reason}-${item.label}`}>{item.label}</li>
          ))}
        </ul>
      </div>
    );
  }

  if (data.status === "too_many_sections") {
    return (
      <p className="min-w-0 rounded-lg border p-3 text-sm text-destructive-strong">
        <Bilingual
          copy={{
            en: `This would make ${data.count} sections; a plan holds at most ${data.limit}.`,
            zh: `這樣會有 ${data.count} 個班別，但一個課表最多只能有 ${data.limit} 個。`,
          }}
        />
      </p>
    );
  }

  if (data.status === "needs_section") {
    return (
      <div className="min-w-0 space-y-2 rounded-lg border p-3 text-sm">
        <p>
          <Bilingual
            copy={{
              en: `Pick a section of ${data.courseCode} (${data.instructor}):`,
              zh: `請選擇 ${data.courseCode}（${data.instructor}）的班別：`,
            }}
          />
        </p>
        <ul className="space-y-1 text-muted-foreground">
          {data.options.map((option) => (
            <li key={option.section}>{`${option.section} · ${option.meetings.join(", ")}`}</li>
          ))}
        </ul>
      </div>
    );
  }

  if (data.status === "no_timetable") {
    if (data.timetable === "no_plan") {
      return (
        <p className="min-w-0 rounded-lg border p-3 text-sm text-muted-foreground">
          <span className="block">
            You don&apos;t have a saved timetable yet.{" "}
            <Link href="/timetable" className="underline-offset-2 hover:underline">
              My Timetable
            </Link>
          </span>
          <span lang="zh-Hant" className="block">
            你還沒有已儲存的課表。{" "}
            <Link href="/timetable" className="underline-offset-2 hover:underline">
              我的課表
            </Link>
          </span>
        </p>
      );
    }
    if (data.timetable === "loading") {
      return (
        <p className="min-w-0 rounded-lg border p-3 text-sm text-muted-foreground">
          <Bilingual
            copy={{
              en: "Your timetable is still loading. Ask again in a moment.",
              zh: "課表還在載入，請稍後再問。",
            }}
          />
        </p>
      );
    }
    return (
      <ToolFailureAlert message={<Bilingual copy={READ_FAILURE} />} />
    );
  }

  if (data.status === "term_mismatch") {
    return (
      <p className="min-w-0 rounded-lg border p-3 text-sm text-muted-foreground">
        <Bilingual
          copy={{
            en: `Your timetable is for ${data.planTerm}; class times are only available for ${data.catalogTerm}.`,
            zh: `你的課表屬於 ${data.planTerm}，上課時間只提供 ${data.catalogTerm} 的資料。`,
          }}
        />
      </p>
    );
  }

  if (data.status === "not_found") {
    return (
      <p className="min-w-0 rounded-lg border p-3 text-sm text-muted-foreground">
        <Bilingual copy={{ en: "No such section on this site.", zh: "本站沒有這個班別。" }} />
      </p>
    );
  }

  return <ToolFailureAlert message={<Bilingual copy={PREVIEW_FAILURE} />} />;
}

export function TimetablePreviewToolResult({
  status,
  result,
}: {
  status: "inProgress" | "executing" | "complete";
  result?: string;
}) {
  if (status === "inProgress" || status === "executing") {
    return <PreviewLoading />;
  }

  const view = parseTimetablePreviewResult(result ?? "");
  if (view.kind === "malformed") {
    return <ToolFailureAlert message={<Bilingual copy={PREVIEW_FAILURE} />} />;
  }

  if (view.data.status === "invalid_request" || view.data.status === "temporarily_unavailable") {
    return <ToolFailureAlert message={<Bilingual copy={PREVIEW_FAILURE} />} />;
  }

  return <PreviewBody data={view.data} />;
}

export function useTimetablePreviewToolRender(): void {
  useRenderTool(
    {
      name: PREVIEW_TIMETABLE_TOOL_NAME,
      parameters: z.object({}).passthrough(),
      render: ({ status, result }) => (
        <TimetablePreviewToolResult status={status} result={result} />
      ),
    },
    [],
  );
}
